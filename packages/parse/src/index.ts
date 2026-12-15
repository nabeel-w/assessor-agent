/** @aa/parse: file-type detection, parsers (PDF, DOCX, XLSX, email, text, images, zip), positions. */
import type { ParserPort } from "@aa/core";
import { textPlainParser } from "#src/text-plain.ts";

export { textPlainParser };

/** Every parser the parse worker registers. */
export const BUILT_IN_PARSERS: readonly ParserPort[] = [textPlainParser];
