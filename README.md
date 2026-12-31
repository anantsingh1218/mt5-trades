# mt5-trades

Reads a MetaTrader 5 account history report (HTML or Excel) and returns its closed trades as clean, typed objects.

An MT5 report is made for people to read: several tables in one file, repeated column names, and numbers like `1 234.56`. This module finds the right table, checks every value, and tells you about any row it could not read.

## Try the demo

Needs Node 22.15 or later.

```sh
npm install
npm run demo -- demo/report.html
```

This prints the trades and two net profit figures, which should both be 1407.64. On older Node 22 versions you will also see an `ExperimentalWarning`, which is harmless.

To try your own report, replace the path. These demo files are included, all with made-up data:

| File | What it shows | Trades | Skipped |
| --- | --- | --- | --- |
| `demo/report.html` | A normal report | 12 | 0 |
| `demo/report.xlsx` | The same report in Excel format | 12 | 0 |
| `demo/messy.html` | The same report with 4 damaged rows | 8 | 4 |
| `demo/cut-off.html` | The same report, cut off in the middle of trade 8 | 7 | 1 |

## Get your own report

In MT5, right-click the **History** tab, choose **Report**, then HTML or Open XML (Excel). The report must be in English.

## Use it in code

The package is not on npm. Build it here, then install it from your own project by its folder path:

```sh
npm run build
cd ../your-project
npm install ../mt5-trades
```

```ts
import { readFile } from "node:fs/promises";
import { parseReport } from "mt5-trades";

const report = parseReport(await readFile("ReportHistory.html"));
```

Pass the raw bytes, not a string. In a browser, use `new Uint8Array(await file.arrayBuffer())`.

| Field | Meaning |
| --- | --- |
| `trades` | The closed trades |
| `skipped` | Rows that could not be read, each with a reason |
| `truncated` | True if an HTML file ends early |
| `netProfit` | Profit + commission + swap, added up over `trades` |
| `reportedNetProfit` | The report's own Total Net Profit, or `null` if missing |

A trade looks like this:

```ts
{
  symbol: "EURUSD",
  side: "buy",
  volume: 0.5,
  openTime: "2024-03-04T09:15:02",
  closeTime: "2024-03-04T14:42:10",
  openPrice: 1.085,
  closePrice: 1.0882,
  profit: 160,
  commission: -3.5,
  swap: 0
}
```

## How it works

```mermaid
flowchart TD
  file["MT5 report (raw bytes)"] -->|HTML| html["html.ts: read table rows, drop hidden cells"]
  file -->|Excel| xlsx["xlsx.ts: unzip, read sheet rows"]
  html --> rows["Rows of cell texts"]
  xlsx --> rows
  rows --> find["index.ts: find the Positions table, match columns by name"]
  find --> check["Check every value in each row"]
  check -->|valid| trades["trades"]
  check -->|damaged| skipped["skipped, with a reason"]
  trades --> total["netProfit"]
  rows --> stated["reportedNetProfit"]
```

Both readers produce the same plain rows, so the trade rules exist only once.

## Good to know

- **Times are broker server time.** The report has no timezone, so they are strings without one. `new Date(openTime)` would treat them as your local time.
- **Bad values never become 0.** The row goes to `skipped` instead.
- **If the two net profits differ, look closer.** Trades may be missing. They can also differ for a harmless reason, such as commission already charged on a position that is still open.
- **It throws** if there is no Positions table (which includes non-English reports), the columns are not the expected ones, or an Excel file is damaged.

## Develop

```sh
npm test            # run the tests
npm run typecheck   # check the types
npm run build       # write the JavaScript to dist/
```

| Path | What it holds |
| --- | --- |
| `src/` | The parser: `index.ts`, `html.ts`, `xlsx.ts` |
| `test/` | The tests |
| `demo/` | Sample reports and the script that prints them |
