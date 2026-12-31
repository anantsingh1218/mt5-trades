// Usage: npm run demo -- path/to/report.html
import { readFileSync } from "node:fs";
import { parseReport } from "../src/index.ts";

const path = process.argv[2] ?? "demo/report.html";

try {
  const report = parseReport(readFileSync(path));

  console.log(`${path}: ${report.trades.length} closed trades`);
  console.table(report.trades);

  for (const { reason, cells } of report.skipped) {
    console.log(`Skipped: ${reason}\n  ${cells.join(" | ")}`);
  }
  if (report.truncated) console.log("Warning: the file is cut off, so trades may be missing.");

  console.log(`Net profit from these trades: ${report.netProfit}`);
  console.log(`Net profit stated in report:  ${report.reportedNetProfit ?? "not found"}`);
} catch (error) {
  console.error(`Could not read ${path}: ${(error as Error).message}`);
  process.exitCode = 1;
}
