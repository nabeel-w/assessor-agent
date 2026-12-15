/** @aa/parse: file-type detection, parsers (PDF, DOCX, XLSX, email, text, images, zip), positions. */
export type { LeafContext, LeafParser } from "#src/leaf.ts";
export { MEDIA, mediaTypeForName } from "#src/media-types.ts";
/**
 * `createParsers(LEAF_PARSERS, PARSE_LIMITS, guard)` gives every parser the parse worker
 * registers, one per media type a caller may claim (with `application/octet-stream` for no
 * claim). Each sniffs the bytes it gets and parses them as what they are; zips, `.eml` and
 * `.msg` come back with every file inside as `entries`.
 */
export { createParsers, LEAF_PARSERS } from "#src/registry.ts";
