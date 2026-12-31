/** Reads every table row of an HTML report as a list of cell texts. */
export function readHtml(html: string): string[][] {
  // Splitting on <tr> keeps a damaged row from swallowing the one after it.
  return html.split(/<tr\b[^>]*>/i).slice(1).map((row) => {
    const cells = [...row.matchAll(/<(td|th)\b([^>]*)>(.*?)<\/\1>/gis)];
    // With no complete cell, keep the raw text so the row can still be reported.
    if (cells.length === 0) return [toText(row)];
    return cells
      // MT5 puts a hidden comment cell in each trade row, with no matching header.
      .filter(([, , attributes]) => !/\bhidden\b/i.test(attributes!))
      .map(([, , , content]) => toText(content!));
  });
}

export function decode(file: Uint8Array): string {
  // UTF-16 LE starts with the marker FF FE, or has a zero after each ASCII character.
  const isUtf16 = (file[0] === 0xff && file[1] === 0xfe) || file[1] === 0;
  return new TextDecoder(isUtf16 ? "utf-16le" : "utf-8").decode(file);
}

/** Drops tags, including one cut off at the end, and decodes common entities. */
export function toText(markup: string): string {
  return markup
    .replace(/<[^>]*(>|$)/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();
}
