import { fromPromise, ok, type ParsedSegment, type ParserPort } from "@aa/core";
import { type Cell, readXlsx, type Sheet } from "hucre";
import { toParseFailed } from "#src/failures.ts";
import { cellText } from "#src/sheet/cell-text.ts";
import { type CellText, rowSegment } from "#src/sheet/row-segment.ts";

export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Cells keyed `"row,col"` (0-based, as hucre's sparse read returns them), grouped by row. */
function cellsByRow(cells: ReadonlyMap<string, Cell>): Map<number, CellText[]> {
  const rows = new Map<number, CellText[]>();
  for (const [key, cell] of cells) {
    const [row, col] = key.split(",").map(Number) as [number, number];
    const list = rows.get(row) ?? [];
    list.push({ col, text: cellText(cell) });
    rows.set(row, list);
  }
  return rows;
}

/** A sheet's name, then one segment per row with text, all on page `page`. */
function sheetSegments(sheet: Sheet, page: number): ParsedSegment[] {
  const segments: ParsedSegment[] = sheet.name === "" ? [] : [{ text: sheet.name, page }];
  const rows = cellsByRow(sheet.cells ?? new Map());
  for (const row of [...rows.keys()].sort((a, b) => a - b)) {
    const cells = (rows.get(row) ?? []).sort((a, b) => a.col - b.col);
    const segment = rowSegment(row, cells);
    if (segment !== undefined) segments.push({ ...segment, page });
  }
  return segments;
}

/**
 * XLSX through hucre: each worksheet is a page, numbered in tab order from 1. A sheet's name is
 * its first segment, then each row with text is one segment with its cell range. The read is
 * sparse, so memory follows the cells the file holds, not their bounding box; formulas give their
 * cached results and are never evaluated.
 */
export const xlsxParser: ParserPort = {
  mediaType: XLSX,
  async parse(bytes) {
    const read = await fromPromise(readXlsx(bytes, { sparse: true }), toParseFailed);
    if (!read.ok) return read;
    const segments = read.value.sheets.flatMap((sheet, i) => sheetSegments(sheet, i + 1));
    return ok({ mediaType: XLSX, segments });
  },
};
