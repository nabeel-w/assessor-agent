import { err, ok, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";

/** Byte-order marks we honour; without one, text must be UTF-8. */
const BYTE_ORDER_MARKS = [
  { mark: [0xef, 0xbb, 0xbf], encoding: "utf-8" },
  { mark: [0xff, 0xfe], encoding: "utf-16le" },
  { mark: [0xfe, 0xff], encoding: "utf-16be" },
] as const;

/**
 * Decodes a text file strictly: the encoding its byte-order mark names (the mark is dropped), or
 * UTF-8. Bytes that are not valid in that encoding fail rather than turn into replacement
 * characters, so no guess about a legacy code page ever reaches the evidence text.
 */
export function decodeText(bytes: Uint8Array): Result<string> {
  const bom = BYTE_ORDER_MARKS.find(({ mark }) => mark.every((byte, i) => bytes[i] === byte));
  try {
    return ok(new TextDecoder(bom?.encoding ?? "utf-8", { fatal: true }).decode(bytes));
  } catch {
    return err(PARSE_ERRORS.unreadable);
  }
}
