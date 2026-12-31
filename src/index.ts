import { decode, readHtml } from "./html.ts";
import { readXlsx } from "./xlsx.ts";

export interface Trade {
  symbol: string;
  side: "buy" | "sell";
  volume: number;
  /** Broker server time, e.g. "2024-03-05T09:15:00". The report gives no timezone. */
  openTime: string;
  closeTime: string;
  openPrice: number;
  closePrice: number;
  profit: number;
  commission: number;
  swap: number;
}

export interface SkippedRow {
  reason: string;
  /** The row's visible cells, so it can be found in the original report. */
  cells: string[];
}

export interface ParsedReport {
  trades: Trade[];
  skipped: SkippedRow[];
  /** True when an HTML file has no closing </html>, so trades may be missing. */
  truncated: boolean;
  /** Profit, commission and swap added up over `trades`. */
  netProfit: number;
  /** The report's own "Total Net Profit", or null if it is missing. */
  reportedNetProfit: number | null;
}

const NEXT_TABLE = /^(orders|deals|open positions|working orders|results)$/i;

/** Reads the closed trades from an MT5 history report, saved as HTML or Excel. */
export function parseReport(file: Uint8Array): ParsedReport {
  const isXlsx = file[0] === 0x50 && file[1] === 0x4b; // every zip starts with "PK"
  const html = isXlsx ? "" : decode(file);
  const rows = isXlsx ? readXlsx(file) : readHtml(html);

  const title = rows.findIndex((cells) => cells.length === 1 && /^positions$/i.test(cells[0]!));
  if (title === -1) {
    throw new Error("No Positions table found. Expected an English MT5 history report.");
  }

  const header = rows[title + 1] ?? [];
  const columns = findColumns(header);
  const trades: Trade[] = [];
  const skipped: SkippedRow[] = [];

  for (const cells of rows.slice(title + 2)) {
    if (cells.length === 1 && NEXT_TABLE.test(cells[0]!)) break;
    if (cells.every((cell) => cell === "")) continue;

    try {
      if (cells.length !== header.length) {
        throw new Error(`expected ${header.length} cells, found ${cells.length}`);
      }
      trades.push(toTrade(cells, columns));
    } catch (error) {
      skipped.push({ reason: (error as Error).message, cells });
    }
  }

  return {
    trades,
    skipped,
    truncated: !isXlsx && !/<\/html>/i.test(html),
    netProfit: sumNetProfit(trades),
    reportedNetProfit: findReportedNetProfit(rows),
  };
}

function sumNetProfit(trades: Trade[]): number {
  const total = trades.reduce((sum, trade) => sum + trade.profit + trade.commission + trade.swap, 0);
  return Number(total.toFixed(8)); // 0.1 + 0.2 gives 0.30000000000000004
}

function findReportedNetProfit(rows: string[][]): number | null {
  for (const cells of rows) {
    const label = cells.findIndex((cell) => /^total net profit:?$/i.test(cell));
    if (label === -1) continue;
    const value = cells.slice(label + 1).find((cell) => cell !== "") ?? "";
    return NUMBER.test(value) ? toNumber(value) : null;
  }
  return null;
}

type Columns = Record<keyof Trade, number>;

function findColumns(header: string[]): Columns {
  const names = header.map((name) => name.toLowerCase());
  // Time and Price appear twice: the first is the open, the last is the close.
  const columns: Columns = {
    symbol: names.indexOf("symbol"),
    side: names.indexOf("type"),
    volume: names.indexOf("volume"),
    openTime: names.indexOf("time"),
    closeTime: names.lastIndexOf("time"),
    openPrice: names.indexOf("price"),
    closePrice: names.lastIndexOf("price"),
    profit: names.indexOf("profit"),
    commission: names.indexOf("commission"),
    swap: names.indexOf("swap"),
  };
  const indexes = Object.values(columns);
  if (indexes.includes(-1) || new Set(indexes).size !== indexes.length) {
    throw new Error(`Unexpected Positions columns: ${header.join(", ") || "none"}`);
  }
  return columns;
}

function toTrade(cells: string[], columns: Columns): Trade {
  const text = (field: keyof Trade) => cells[columns[field]]!;
  const number = (field: keyof Trade) => parseNumber(text(field), field);
  const time = (field: keyof Trade) => parseTime(text(field), field);

  const symbol = text("symbol");
  if (!symbol) throw new Error("missing symbol");

  const side = text("side").toLowerCase();
  if (side !== "buy" && side !== "sell") throw new Error(`invalid side: "${side}"`);

  return {
    symbol,
    side,
    volume: number("volume"),
    openTime: time("openTime"),
    closeTime: time("closeTime"),
    openPrice: number("openPrice"),
    closePrice: number("closePrice"),
    profit: number("profit"),
    commission: number("commission"),
    swap: number("swap"),
  };
}

/** Matches "1234.56", "1 234.56" and Excel's "1.5E-05". */
const NUMBER = /^-?(\d+|\d{1,3}(\s\d{3})+)(\.\d+)?(E[+-]?\d+)?$/i;

function toNumber(text: string): number {
  return Number(text.replace(/\s/g, ""));
}

/** Anything that is not a clear number is an error, never 0. */
function parseNumber(text: string, field: string): number {
  if (!NUMBER.test(text)) throw new Error(`invalid ${field}: "${text}"`);
  return toNumber(text);
}

function parseTime(text: string, field: string): string {
  const match = /^(\d{4})\.(\d\d)\.(\d\d) (\d\d:\d\d:\d\d(?:\.\d{3})?)$/.exec(text);
  const iso = match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}` : "";
  // Date turns Feb 30 into Mar 1, so check that the value survives a round trip.
  const date = new Date(`${iso}Z`);
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(iso)) {
    throw new Error(`invalid ${field}: "${text}"`);
  }
  return iso;
}
