/** A cell reference split into its column letters and its row number. */
interface Cell {
  readonly column: string;
  readonly row: number;
}

const CELL_RANGE = /^([A-Z]{1,3})([1-9]\d{0,6})(?::([A-Z]{1,3})([1-9]\d{0,6}))?$/;

/** Column letters in sheet order: fewer letters first (`Z` before `AA`), then alphabetical. */
const columnBefore = (a: string, b: string): boolean =>
  a.length !== b.length ? a.length < b.length : a < b;

/** The top-left and bottom-right cells of an A1 range (`B2` or `A1:C10`), or undefined. */
function corners(range: string): [Cell, Cell] | undefined {
  const match = CELL_RANGE.exec(range);
  if (match === null) return undefined;
  const [, column = "", row = "", endColumn = column, endRow = row] = match;
  return [
    { column, row: Number(row) },
    { column: endColumn, row: Number(endRow) },
  ];
}

const cellName = (cell: Cell) => `${cell.column}${cell.row}`;

/**
 * The smallest A1 range that holds every range given (the rows a chunk took from one sheet), or
 * undefined when none is given or one is not an A1 range.
 */
export function boundingRange(ranges: readonly string[]): string | undefined {
  let low: Cell | undefined;
  let high: Cell | undefined;
  for (const range of ranges) {
    const found = corners(range);
    if (found === undefined) return undefined;
    const [start, end] = found;
    low = {
      column:
        low === undefined || columnBefore(start.column, low.column) ? start.column : low.column,
      row: Math.min(low?.row ?? start.row, start.row),
    };
    high = {
      column:
        high === undefined || columnBefore(high.column, end.column) ? end.column : high.column,
      row: Math.max(high?.row ?? end.row, end.row),
    };
  }
  if (low === undefined || high === undefined) return undefined;
  const first = cellName(low);
  const last = cellName(high);
  return first === last ? first : `${first}:${last}`;
}
