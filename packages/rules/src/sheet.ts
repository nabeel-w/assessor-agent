import type { Chunk } from "@aa/core";
import type { RuleDocument } from "#src/input.ts";

/**
 * A spreadsheet's rows as the rules read them. The parsers give each row as one line with its
 * cells joined by tabs (empty cells inside a row kept, so columns line up), and each sheet as one
 * page; the chunker carries a chunk's last rows into the next as overlap, which is taken off here
 * so each row is read once.
 */

/** One row: its sheet (page, from 1) and its cells, trimmed. */
export interface SheetRow {
  readonly sheet: number;
  readonly cells: readonly string[];
}

const linesOf = (chunk: Chunk) => chunk.text.split("\n").filter((line) => line.trim() !== "");

/** How many lines `next` starts with that `previous` ends with: the chunker's overlap. */
function overlap(previous: readonly string[], next: readonly string[]): number {
  for (let size = Math.min(previous.length - 1, next.length); size > 0; size--) {
    const tail = previous.slice(previous.length - size);
    if (tail.every((line, i) => line === next[i])) return size;
  }
  return 0;
}

/** Every row of the file's own sheets (not of files inside an archive), in order, once each. */
export function sheetRows(document: RuleDocument): SheetRow[] {
  const rows: SheetRow[] = [];
  let previous: { sheet: number; lines: string[] } | undefined;
  for (const chunk of document.chunks) {
    if (chunk.entryPath !== undefined) continue;
    const sheet = chunk.page ?? 1;
    const lines = linesOf(chunk);
    const carried = previous?.sheet === sheet ? overlap(previous.lines, lines) : 0;
    for (const line of lines.slice(carried)) {
      rows.push({ sheet, cells: line.split("\t").map((cell) => cell.trim()) });
    }
    previous = { sheet, lines };
  }
  return rows;
}
