/** @aa/parse: file-type detection, parsers (PDF, DOCX, XLSX, email, text, images, zip), positions. */
import type { ParserPort } from "@aa/core";
import { createParsers } from "#src/registry.ts";

export { mediaTypeForName } from "#src/media-types.ts";
export { textPlainParser } from "#src/text-plain.ts";

/**
 * Every parser the parse worker registers, one per media type a caller may claim (with
 * `application/octet-stream` for no claim). Each sniffs the bytes it gets and parses them as
 * what they are; zips, `.eml` and `.msg` come back with every file inside as `entries`.
 */
export const BUILT_IN_PARSERS: readonly ParserPort[] = createParsers();
