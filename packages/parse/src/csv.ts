import type { ParsedSegment } from "@aa/core";
import { MEDIA } from "#src/media-types.ts";
import { csvRecords } from "#src/sheet/csv-records.ts";
import { rowSegment } from "#src/sheet/row-segment.ts";
import { textParser } from "#src/text/text-parser.ts";

function csvSegments(text: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  let row = 0;
  for (const record of csvRecords(text)) {
    const segment = rowSegment(row, record.fields);
    if (segment !== undefined) {
      segments.push({ ...segment, lineStart: record.lineStart, lineEnd: record.lineEnd });
    }
    row++;
  }
  return segments;
}

/**
 * CSV: one segment per record with text in it, holding its fields joined with tabs, the cell
 * range the record would have in a spreadsheet (record n is row n) and the lines it spans.
 */
export const csvParser = textParser(MEDIA.csv, csvSegments);
