import type { ParsedSegment } from "@aa/core";

/** A text's lines, split at `\r\n`, `\r` or `\n`; a final line break does not start another line. */
export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

const isBlank = (line: string) => line.trim() === "";

/** How a format marks block boundaries beyond blank lines (Markdown headings and code fences). */
export interface BlockRules {
  /** True for a line that is a block on its own, such as a heading. */
  readonly isSingleLineBlock?: (line: string) => boolean;
  /**
   * For a line that opens a fenced block, a test for the line that closes it. Everything from the
   * opening line to the closing one, blank lines included, is one block.
   */
  readonly fenceCloser?: (line: string) => ((line: string) => boolean) | undefined;
}

/**
 * Splits lines into blocks: runs of non-blank lines, plus whatever `rules` adds. Each block is one
 * segment with its line range (lines count from 1, starting at `firstLine`) and its lines joined
 * with `\n`.
 */
export function blockSegments(
  lines: readonly string[],
  rules: BlockRules = {},
  firstLine = 1,
): ParsedSegment[] {
  const segments: ParsedSegment[] = [];
  const emit = (start: number, end: number) => {
    if (end > start) {
      const text = lines.slice(start, end).join("\n");
      segments.push({ text, lineStart: firstLine + start, lineEnd: firstLine + end - 1 });
    }
  };
  let start = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    const closes = rules.fenceCloser?.(line);
    if (closes !== undefined || rules.isSingleLineBlock?.(line)) {
      emit(start, i);
      let end = i + 1;
      if (closes !== undefined) {
        while (end < lines.length && !closes(lines[end] as string)) end++;
        end = Math.min(end + 1, lines.length);
      }
      emit(i, end);
      start = i = end;
    } else if (isBlank(line)) {
      emit(start, i);
      start = i = i + 1;
    } else {
      i++;
    }
  }
  emit(start, i);
  return segments;
}
