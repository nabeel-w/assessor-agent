import { aaError, err, ok, type ParserPort } from "@aa/core";

const NOT_UTF8 = aaError("INTERNAL_PARSE_FAILED", "Text is not valid UTF-8");

/** Lines in `text`; a final line break does not start another line. */
function countLines(text: string): number {
  const breaks = text.match(/\r\n|\r|\n/g)?.length ?? 0;
  return /(?:\r\n|\r|\n)$/.test(text) ? breaks : breaks + 1;
}

/**
 * The minimal `text/plain` parser: strict UTF-8 (a leading byte-order mark is dropped), returned
 * as one segment spanning every line. P2-T3 replaces it with the full text parser.
 */
export const textPlainParser: ParserPort = {
  mediaType: "text/plain",
  async parse(bytes) {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return err(NOT_UTF8);
    }
    const segments = text === "" ? [] : [{ text, lineStart: 1, lineEnd: countLines(text) }];
    return ok({ mediaType: "text/plain", segments });
  },
};
