import { ownRawLines, type RuleDocument } from "#src/input.ts";

/**
 * Tables in a document's text. The parsers write a spreadsheet or CSV row as one line with its
 * cells separated by tabs, so a table is a tab-separated header line and the tab-separated lines
 * under it, up to the first line with no tab (a sheet's name, a paragraph). Blank lines inside a
 * table are skipped.
 */

export interface TextTable {
  /** The evidence file the table is in. */
  readonly path: string;
  /** The header cells, trimmed and in lower case. */
  readonly headers: readonly string[];
  /** Each row's cells, trimmed. A row that chunk overlap repeats is read once. */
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
  let current: { headerLine: string; rows: (readonly string[])[]; seen: Set<string> } | undefined;
  for (const raw of ownRawLines(document)) {
    const line = raw.replace(/\r$/, "");
    if (line.trim() === "") continue;
    if (!line.includes("\t")) {
      current = undefined;
      continue;
    }
    if (current?.headerLine === line || current?.seen.has(line)) continue;
    const headers = cellsOf(line).map((cell) => cell.toLowerCase());
    if (current === undefined) {
      if (!isHeader(headers)) continue;
      current = { headerLine: line, rows: [], seen: new Set() };
      tables.push({ path: document.file.originalPath, headers, rows: current.rows });
      continue;
    }
    current.seen.add(line);
    current.rows.push(cellsOf(line));
  }
  return tables;
}
