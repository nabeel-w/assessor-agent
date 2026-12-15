import { splitLines } from "#src/lines.ts";
import { MEDIA } from "#src/media-types.ts";
import { blockSegments } from "#src/text/blocks.ts";
import { textParser } from "#src/text/text-parser.ts";

/** Plain text: one segment per paragraph (lines between blank lines), with its line range. */
export const textPlainParser = textParser(MEDIA.text, (text) => blockSegments(splitLines(text)));
