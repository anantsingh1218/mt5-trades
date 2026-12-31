import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { parseReport } from "../src/index.ts";

const HEADER = ["Time", "Position", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "Price", "Commission", "Swap", "Profit"];
const EURUSD = ["2024.03.05 09:15:00", "1001", "EURUSD", "buy", "0.10", "1.08500", "", "", "2024.03.05 14:30:10", "1.08750", "-0.70", "0.00", "25.00"];
const GOLD = ["2024.03.06 10:00:00", "1002", "XAUUSD", "sell", "1.00", "2 130.50", "", "", "2024.03.08 16:45:00", "2 118.00", "-7.00", "-3.20", "1 250.00"];

const cell = (text: string) => `<td>${text}</td>`;
const title = (text: string) => `<tr><th colspan="14"><div><b>${text}</b></div></th></tr>`;
const header = `<tr>${HEADER.map((name) => cell(`<b>${name}</b>`)).join("")}</tr>`;

/** Matches MT5's layout: the hidden comment cell sits after Type. */
function row(cells: string[]): string {
  const hidden = `<td class="hidden" colspan="8">my comment</td>`;
  return `<tr align="right">${cells.slice(0, 4).map(cell).join("")}${hidden}${cells.slice(4).map(cell).join("")}</tr>`;
}

function change(cells: string[], index: number, value: string): string[] {
  return cells.map((text, i) => (i === index ? value : text));
}

const start = `<html><body><table>${title("Trade History Report")}${title("Positions")}${header}`;
const orders = `${title("Orders")}<tr>${["2024.03.05 09:15:00", "5001", "EURUSD", "buy", "0.10 / 0.10"].map(cell).join("")}</tr>`;
const report = (...rows: string[]) => `${start}${rows.join("\n")}${orders}</table></body></html>`;

const demo = (name: string) => readFileSync(new URL(`../demo/${name}`, import.meta.url));

const utf8 = (html: string) => new TextEncoder().encode(html);
const utf16 = (html: string) => Buffer.from(`\uFEFF${html}`, "utf16le");

test("reads closed trades and ignores the other tables", () => {
  assert.deepEqual(parseReport(utf16(report(row(EURUSD), row(GOLD)))), {
    trades: [
      {
        symbol: "EURUSD", side: "buy", volume: 0.1,
        openTime: "2024-03-05T09:15:00", closeTime: "2024-03-05T14:30:10",
        openPrice: 1.085, closePrice: 1.0875,
        profit: 25, commission: -0.7, swap: 0,
      },
      {
        symbol: "XAUUSD", side: "sell", volume: 1,
        openTime: "2024-03-06T10:00:00", closeTime: "2024-03-08T16:45:00",
        openPrice: 2130.5, closePrice: 2118,
        profit: 1250, commission: -7, swap: -3.2,
      },
    ],
    skipped: [],
    truncated: false,
    netProfit: 1264.1,
    reportedNetProfit: null,
  });
});

test("reads UTF-8 and UTF-16 files, with or without a byte order mark", () => {
  const html = report(row(EURUSD));
  const expected = parseReport(utf16(html));
  assert.equal(expected.trades.length, 1);
  assert.deepEqual(parseReport(utf8(html)), expected);
  assert.deepEqual(parseReport(Buffer.from(html, "utf16le")), expected);
});

test("messy file: keeps good rows and explains each skipped one", () => {
  const { trades, skipped } = parseReport(utf16(report(
    row(change(EURUSD, 12, "")),
    row(change(EURUSD, 5, "1.08.500")),
    row(change(EURUSD, 8, "2024.02.30 10:00:00")),
    row(change(EURUSD, 3, "balance")),
    row(change(EURUSD, 2, "")),
    row(EURUSD.slice(0, 9)),
    row(EURUSD).replace("</tr>", ""),
    "<tr><td></td></tr>",
    "<tr><td>garbage</td></tr>",
    "<tr>1003 EURUSD, no cells left</tr>",
    row(change(GOLD, 2, "S&amp;P500")),
  )));

  assert.deepEqual(trades.map((trade) => trade.symbol), ["EURUSD", "S&P500"]);
  assert.deepEqual(skipped.map((item) => item.reason), [
    'invalid profit: ""',
    'invalid openPrice: "1.08.500"',
    'invalid closeTime: "2024.02.30 10:00:00"',
    'invalid side: "balance"',
    "missing symbol",
    "expected 13 cells, found 9",
    "expected 13 cells, found 1",
    "expected 13 cells, found 1",
  ]);
  assert.equal(skipped[0]!.cells[1], "1001");
});

test("partial file: keeps complete rows and reports the cut wherever it falls", () => {
  const complete = `${start}${row(EURUSD)}`;
  const lastRow = row(GOLD);

  for (let length = 0; length < lastRow.length; length++) {
    const result = parseReport(utf16(complete + lastRow.slice(0, length)));
    assert.equal(result.truncated, true);
    assert.equal(result.trades[0]!.symbol, "EURUSD");
    // The last trade may only appear once every one of its cells is there.
    if (result.trades.length > 1) assert.equal(result.trades[1]!.profit, 1250);
  }
});

test("returns no trades for an empty Positions table", () => {
  assert.deepEqual(parseReport(utf16(report())), {
    trades: [], skipped: [], truncated: false, netProfit: 0, reportedNetProfit: null,
  });
});

test("rejects files it cannot read", () => {
  assert.throws(() => parseReport(utf8("")), /No Positions table/);
  assert.throws(() => parseReport(utf8("<html>hello</html>")), /No Positions table/);
  assert.throws(() => parseReport(demo("report.xlsx").subarray(0, 3000)), /Excel file is damaged/);
  assert.throws(() => parseReport(utf8(report().replace("Swap", "Other"))), /Unexpected Positions columns/);
});

test("demo: HTML and Excel versions give the same trades and match the stated profit", () => {
  const html = parseReport(demo("report.html"));
  assert.equal(html.trades.length, 12);
  assert.deepEqual(html.skipped, []);
  assert.equal(html.netProfit, 1407.64);
  assert.equal(html.reportedNetProfit, 1407.64);
  assert.deepEqual(parseReport(demo("report.xlsx")), html);
});

test("demo: messy and cut-off files keep the good trades and show that some are missing", () => {
  const messy = parseReport(demo("messy.html"));
  assert.equal(messy.trades.length, 8);
  assert.equal(messy.skipped.length, 4);
  assert.notEqual(messy.netProfit, messy.reportedNetProfit);

  const cutOff = parseReport(demo("cut-off.html"));
  assert.equal(cutOff.trades.length, 7);
  assert.equal(cutOff.truncated, true);
  assert.equal(cutOff.reportedNetProfit, null);
});

test("Excel: handles left-out cells, shared text and exponent numbers", () => {
  const shared = ["Positions", ...HEADER, "EURUSD", "buy", "2024.03.05 09:15:00", "2024.03.05 14:30:10"];
  const ref = (text: string, column: string, line: number) =>
    `<x:c r="${column}${line}" t="s"><x:v>${shared.indexOf(text)}</x:v></x:c>`;
  const value = (text: string, column: string) => `<x:c r="${column}3"><x:v>${text}</x:v></x:c>`;
  const sheet = `<x:sheetData><x:row r="1">${ref("Positions", "A", 1)}<x:c r="B1"/></x:row>
    <x:row r="2">${HEADER.map((name, i) => ref(name, "ABCDEFGHIJKLM"[i]!, 2)).join("")}</x:row>
    <x:row r="3">${ref("2024.03.05 09:15:00", "A", 3)}${ref("EURUSD", "C", 3)}${ref("buy", "D", 3)}
      ${value("0.1", "E")}${value("1.5E-05", "F")}${ref("2024.03.05 14:30:10", "I", 3)}
      ${value("2E-05", "J")}${value("0", "K")}${value("0", "L")}${value("25", "M")}</x:row></x:sheetData>`;

  const { trades, skipped } = parseReport(zipSync({
    "xl/worksheets/sheet1.xml": strToU8(sheet),
    "xl/sharedStrings.xml": strToU8(`<x:sst>${shared.map((text) => `<x:si><x:t>${text}</x:t></x:si>`).join("")}</x:sst>`),
  }));

  assert.deepEqual(skipped, []);
  assert.equal(trades[0]!.openPrice, 0.000015);
  assert.equal(trades[0]!.closeTime, "2024-03-05T14:30:10");
  assert.equal(trades[0]!.profit, 25);
});
