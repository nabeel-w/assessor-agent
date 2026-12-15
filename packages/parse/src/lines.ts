import type { ParsedSegment } from "@aa/core";

/** Lines in `text`; a final line break does not start another line. */
function countLines(text: string): number {
  const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0;
  return /(?:\r\n|\r|\n)$/.test(text) ? breaks : breaks + 1;
}

/** `text` as one segment spanning every line, or no segment for empty text. */
export function wholeTextSegments(text: string): ParsedSegment[] {
  return text === "" ? [] : [{ text, lineStart: 1, lineEnd: countLines(text) }];
}
