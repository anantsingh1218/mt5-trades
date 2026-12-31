import { strFromU8, unzipSync } from "fflate";
import { toText } from "./html.ts";

const SHEET = /^xl\/worksheets\/[^/]+\.xml$/;
const SHARED = "xl/sharedStrings.xml";

/** An .xlsx file is a zip of XML files. Reads the first sheet as rows of cell texts. */
export function readXlsx(file: Uint8Array): string[][] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(file, { filter: ({ name }) => SHEET.test(name) || name === SHARED });
  } catch {
    throw new Error("The Excel file is damaged or incomplete. Export it again from MT5.");
  }

  const sheet = Object.keys(files).filter((name) => SHEET.test(name)).sort()[0];
  if (!sheet) throw new Error("The Excel file has no worksheet.");

  // Excel stores repeated text once, in a shared list that cells point to by index.
  const shared = xml(files[SHARED]).split(/<si\b[^>]*>/).slice(1).map(toText);

  return xml(files[sheet]).split(/<row\b[^>]*>/).slice(1).map((row) => {
    const cells: string[] = [];
    for (const [, attributes, content = ""] of row.matchAll(/<c\b([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
      const type = /\bt="(\w+)"/.exec(attributes!)?.[1];
      // Empty cells can be left out, so "J7" decides the position, not the order.
      const letters = /\br="([A-Z]+)/.exec(attributes!)?.[1];
      const text = toText(content);
      cells[letters ? columnIndex(letters) : cells.length] =
        type === "s" ? shared[Number(text)] ?? "" : text;
    }
    while (cells.length > 0 && !cells.at(-1)) cells.pop();
    return Array.from(cells, (cell) => cell ?? "");
  });
}

/** Decodes XML and removes namespace prefixes, so <x:row> reads like <row>. */
function xml(data: Uint8Array | undefined): string {
  return data ? strFromU8(data).replace(/<(\/?)\w+:/g, "<$1") : "";
}

/** "A" is 0, "Z" is 25, "AA" is 26. */
function columnIndex(letters: string): number {
  return [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}
