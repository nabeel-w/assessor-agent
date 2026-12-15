import type { ParsedSegment } from "@aa/core";

/** Excel's grid, 0-based: columns A to XFD, rows 1 to 1,048,576. */
const MAX_COL_INDEX = 16_383;
const MAX_ROW_INDEX = 1_048_575;

const LETTERS = 26;
const CODE_A = 65;

/** A 0-based column as letters: 0 is A, 25 is Z, 26 is AA, 16,383 is XFD. */
export function columnLetters(col: number): string {
  const codes: number[] = [];
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / LETTERS)) {
    codes.unshift(CODE_A + ((n - 1) % LETTERS));
  }
  return String.fromCharCode(...codes);
}

/*
 * Ranges are built with `join`, which gives a flat string. Concatenation would keep a rope of
 * the parts alive in every segment, about 90 bytes more per row on a large sheet or CSV.
 */
const cellRef = (row: number, col: number): string => [columnLetters(col), row + 1].join("");

/**
 * `B2` or `B2:D2` for a run of one row, or undefined off Excel's grid: past it (a very wide or
 * long CSV), or a row number a damaged worksheet does not give as a whole number from 1.
 */
function rowRange(row: number, firstCol: number, lastCol: number): string | undefined {
  if (!Number.isInteger(row) || row < 0 || row > MAX_ROW_INDEX || lastCol > MAX_COL_INDEX) {
    return undefined;
  }
  const first = cellRef(row, firstCol);
  return firstCol === lastCol ? first : [first, cellRef(row, lastCol)].join(":");
}

/**
 * One spreadsheet row as a segment: the cells from its first to its last with text, joined with
 * tabs (an empty cell in between stays an empty field, so columns line up), with that range in
 * A1 notation. `row` is 0-based and `cells[col]` is the text of 0-based column `col`, "" when the
 * cell is empty; a row with no text gives undefined.
 */
export function rowSegment(row: number, cells: readonly string[]): ParsedSegment | undefined {
  const first = cells.findIndex((text) => text !== "");
  if (first < 0) return undefined;
  const last = cells.findLastIndex((text) => text !== "");
  const segment: ParsedSegment = { text: cells.slice(first, last + 1).join("\t") };
  const cellRange = rowRange(row, first, last);
  return cellRange === undefined ? segment : { ...segment, cellRange };
}
