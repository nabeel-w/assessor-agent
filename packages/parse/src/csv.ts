import type { ParsedSegment } from "@aa/core";
import { csvRecords } from "#src/sheet/csv-records.ts";
import { rowSegment } from "#src/sheet/row-segment.ts";
import { textParser } from "#src/text/text-parser.ts";

export const TEXT_CSV = "text/csv";

function csvSegments(text: string): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  let row = 0;
  for (const record of csvRecords(text)) {
    const cells = record.fields.map((field, col) => ({ col, text: field }));
    const segment = rowSegment(row, cells);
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
export const csvParser = textParser(TEXT_CSV, csvSegments);
