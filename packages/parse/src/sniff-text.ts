/** Header names that mark a message; a text needs two of them, one an origin header. */
const MESSAGE_HEADERS = new Set([
  "from",
  "to",
  "cc",
  "subject",
  "date",
  "received",
  "return-path",
  "message-id",
  "mime-version",
  "delivered-to",
]);
const ORIGIN_HEADERS = ["from", "received", "return-path"];
/** A header field: printable ASCII name without a colon, then a colon (RFC 5322, 2.2). */
const FIELD = /^([\x21-\x39\x3b-\x7e]+):/;
const MAX_HEADER_LINES = 500;

/**
 * True if `text` starts with an RFC 5322 header block: every line up to the first blank line is
 * a header field or its folded continuation, and the block names at least two message headers,
 * one of them From, Received or Return-Path.
 */
export function looksLikeEmail(text: string): boolean {
  const names = new Set<string>();
  const lines = text.split(/\r?\n/, MAX_HEADER_LINES + 1);
  for (const [i, line] of lines.entries()) {
    if (line === "") break;
    if (i === MAX_HEADER_LINES) return false;
    if (i > 0 && (line.startsWith(" ") || line.startsWith("\t"))) continue;
    const name = FIELD.exec(line)?.[1]?.toLowerCase();
    if (name === undefined) return false;
    if (MESSAGE_HEADERS.has(name)) names.add(name);
  }
  return names.size >= 2 && ORIGIN_HEADERS.some((name) => names.has(name));
}
