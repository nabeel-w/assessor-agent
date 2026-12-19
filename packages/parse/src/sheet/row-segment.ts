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
 * How many empty cells before a row's first text are kept as empty fields. A sheet stores only the
 * cells it has, so a row whose one cell is far to the right would otherwise turn a few bytes into
 * thousands of tabs; a row that starts further right starts at its first cell, as its range says.
 */
export const LEADING_GAP_MAX = 64;

/**
 * One spreadsheet row as a segment: the cells from column A (or, past `LEADING_GAP_MAX` empty
 * cells, from its first with text) to its last with text, joined with tabs. An empty cell, leading
 * or in between, stays an empty field, so a row lines up with its header (#141). That range is in
 * A1 notation. `row` is 0-based and `cells[col]` is the text of 0-based column `col`, "" when the
 * cell is empty; a row with no text gives undefined.
 */
export function rowSegment(row: number, cells: readonly string[]): ParsedSegment | undefined {
  const last = cells.findLastIndex((text) => text !== "");
  if (last < 0) return undefined;
  const first = cells.findIndex((text) => text !== "");
  const start = first > LEADING_GAP_MAX ? first : 0;
  const segment: ParsedSegment = { text: cells.slice(start, last + 1).join("\t") };
  const cellRange = rowRange(row, start, last);
  return cellRange === undefined ? segment : { ...segment, cellRange };
}
