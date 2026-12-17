import type { ParsedSegment } from "@aa/core";

/** A text's lines, split at `\r\n`, `\r` or `\n`; a final line break does not start another line. */
export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** `text` as one segment spanning every line, or no segment for empty text. */
export function wholeTextSegments(text: string): ParsedSegment[] {
  return text === "" ? [] : [{ text, lineStart: 1, lineEnd: splitLines(text).length }];
}
