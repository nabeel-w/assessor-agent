import { ownRawLines, type RuleDocument } from "#src/input.ts";

/**
 * A file's own text, line by line, with each line taken once. Ingest carries the last few
 * segments of a chunk into the next one on the same page (15% overlap), so `ownLines` can give a
 * line twice; here the lines a chunk starts with that end the chunk before it are dropped.
 */

/** One line of a file's own text and the page (or sheet) it is on. */
export interface PagedLine {
  readonly page: number | undefined;
  readonly text: string;
}

/** How many lines `after` starts with that `before` ends with (never all of `after`). */
function sharedLines(before: readonly string[], after: readonly string[]): number {
  for (let n = Math.min(before.length, after.length - 1); n > 0; n--) {
    const tail = before.slice(before.length - n);
    if (tail.every((line, i) => line === after[i])) return n;
  }
  return 0;
}

/** Whether any of the file's own chunks is a run of spreadsheet or CSV rows. */
export const isTabular = (document: RuleDocument): boolean =>
  document.chunks.some((chunk) => chunk.entryPath === undefined && chunk.cellRange !== undefined);

/**
 * The file's own lines as written (a table row's leading tabs kept), blank lines dropped, each
 * once, with their page.
 */
export function pagedRawLines(document: RuleDocument): PagedLine[] {
  const lines: PagedLine[] = [];
  let before: { page: number | undefined; lines: string[] } | undefined;
  for (const chunk of document.chunks) {
    if (chunk.entryPath !== undefined) continue;
    const own = ownRawLines({ file: document.file, chunks: [chunk] })
      .map((line) => line.replace(/\r$/, ""))
      .filter((line) => line.trim() !== "");
    const shared =
      before !== undefined && before.page === chunk.page ? sharedLines(before.lines, own) : 0;
    for (const text of own.slice(shared)) lines.push({ page: chunk.page, text });
    before = { page: chunk.page, lines: own };
  }
  return lines;
}

/** `pagedRawLines`, trimmed. */
export const pagedLines = (document: RuleDocument): PagedLine[] =>
  pagedRawLines(document).map(({ page, text }) => ({ page, text: text.trim() }));
