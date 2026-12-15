import { blockSegments, splitLines } from "#src/text/blocks.ts";
import { textParser } from "#src/text/text-parser.ts";

export const TEXT_PLAIN = "text/plain";

/** Plain text: one segment per paragraph (lines between blank lines), with its line range. */
export const textPlainParser = textParser(TEXT_PLAIN, (text) => blockSegments(splitLines(text)));
