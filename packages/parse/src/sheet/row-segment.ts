import type { ParsedSegment } from "@aa/core";
import { cellRef } from "hucre";

/** Excel's grid, 0-based: columns A to XFD, rows 1 to 1,048,576. */
const MAX_COL_INDEX = 16_383;
const MAX_ROW_INDEX = 1_048_575;

/** One cell's text at a 0-based column. */
export interface CellText {
  readonly col: number;
  readonly text: string;
}

/** `B2` or `B2:D2` for a run of one row, or undefined beyond Excel's grid (a very wide CSV). */
function rowRange(row: number, firstCol: number, lastCol: number): string | undefined {
  if (row > MAX_ROW_INDEX || lastCol > MAX_COL_INDEX) return undefined;
  const first = cellRef(row, firstCol);
  return firstCol === lastCol ? first : `${first}:${cellRef(row, lastCol)}`;
}

/**
 * One spreadsheet row as a segment: the cells from its first to its last non-empty cell, joined
 * with tabs (an empty cell in between stays an empty field, so columns line up), with that range
 * in A1 notation. `row` is 0-based and `cells` are in column order; a row with no text gives
 * undefined.
 */
export function rowSegment(row: number, cells: readonly CellText[]): ParsedSegment | undefined {
  const filled = cells.filter((cell) => cell.text !== "");
  const first = filled[0];
  const last = filled.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const fields = new Array<string>(last.col - first.col + 1).fill("");
  for (const cell of filled) fields[cell.col - first.col] = cell.text;
  const segment: ParsedSegment = { text: fields.join("\t") };
  const cellRange = rowRange(row, first.col, last.col);
  return cellRange === undefined ? segment : { ...segment, cellRange };
}
