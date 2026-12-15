import { fromPromise, ok, type ParsedSegment, type ParserPort } from "@aa/core";
import { toParseFailed } from "#src/failures.ts";
import { cellText } from "#src/sheet/cell-text.ts";
import { rowSegment } from "#src/sheet/row-segment.ts";

export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * A strict read of every sheet that keeps at most one cell (`range`). It checks each part's
 * CRC, decodes UTF-8 strictly and refuses XML cut off inside a tag, none of which the row stream
 * does, so a damaged sheet still fails as it did before streaming. It also names the sheets.
 * Neither read checks that every element closes: a sheet cut off between two tags reads as the
 * rows before the cut.
 */
const STRICT_CHECK = { sparse: true, range: "A1:A1" } as const;

/**
 * Every sheet's name and text, streamed a row at a time, so memory follows the rows in flight and
 * not every cell of the workbook at once.
 */
async function workbookSegments(bytes: Uint8Array): Promise<ParsedSegment[]> {
  const { readXlsx, streamXlsxRows } = await import("hucre/xlsx");
  const { sheets } = await readXlsx(bytes, STRICT_CHECK);
  const segments: ParsedSegment[] = [];
  for (const [index, { name }] of sheets.entries()) {
    const page = index + 1;
    if (name !== "") segments.push({ text: name, page });
    for await (const row of streamXlsxRows(bytes, { sheet: index })) {
      const segment = rowSegment(row.index, row.values.map(cellText));
      if (segment !== undefined) segments.push({ ...segment, page });
    }
  }
  return segments;
}

/**
 * XLSX through hucre: each worksheet is a page, numbered in tab order from 1. A sheet's name is
 * its first segment, then each row with text, in the order the file stores them, is one segment
 * with its cell range. Formulas give their cached results and are never evaluated. hucre is
 * loaded on first use, so only the parse worker pays for it.
 */
export const xlsxParser: ParserPort = {
  mediaType: XLSX,
  async parse(bytes) {
    const read = await fromPromise(workbookSegments(bytes), toParseFailed);
    return read.ok ? ok({ mediaType: XLSX, segments: read.value }) : read;
  },
};
