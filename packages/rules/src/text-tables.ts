import type { RuleDocument } from "#src/input.ts";
import { pagedRawLines } from "#src/own-text.ts";

/**
 * Tables in a document's text. The parsers write a spreadsheet or CSV row as one line with its
 * cells separated by tabs, and each sheet as one page, so a table is a tab-separated header line
 * and the tab-separated lines under it on the same page, up to the first line with no tab (a
 * sheet's name, a paragraph). Each line is read once (`pagedRawLines`).
 */

export interface TextTable {
  /** The evidence file the table is in. */
  readonly path: string;
  /** The page (a workbook's sheet) the table is on. */
  readonly page: number | undefined;
  /** The header cells as written, trimmed. */
  readonly headerCells: readonly string[];
  /** The header cells, trimmed and in lower case. */
  readonly headers: readonly string[];
  /** Each row's cells, trimmed. */
  readonly rows: readonly (readonly string[])[];
}

const cellsOf = (line: string) => line.split("\t").map((cell) => cell.trim());

/** The index of the first header that is one of `names` (lower case), or undefined. */
export function columnOf(table: TextTable, names: readonly string[]): number | undefined {
  const index = table.headers.findIndex((header) => names.includes(header));
  return index === -1 ? undefined : index;
}

/** Every table in `document` whose header cells (trimmed, lower case) `isHeader` accepts. */
export function textTables(
  document: RuleDocument,
  isHeader: (headers: readonly string[]) => boolean,
): TextTable[] {
  const tables: TextTable[] = [];
  let current: { page: number | undefined; rows: (readonly string[])[] } | undefined;
  for (const { page, text } of pagedRawLines(document)) {
    if (!text.includes("\t") || current?.page !== page) current = undefined;
    if (!text.includes("\t")) continue;
    const cells = cellsOf(text);
    if (current !== undefined) {
      current.rows.push(cells);
      continue;
    }
    const headers = cells.map((cell) => cell.toLowerCase());
    if (!isHeader(headers)) continue;
    current = { page, rows: [] };
    tables.push({
      path: document.file.originalPath,
      page,
      headerCells: cells,
      headers,
      rows: current.rows,
    });
  }
  return tables;
}
