import type { ParserPort } from "@aa/core";
import { csvParser } from "#src/csv.ts";
import { docxParser } from "#src/docx.ts";
import { markdownParser } from "#src/markdown.ts";
import { pdfParser } from "#src/pdf.ts";
import { textPlainParser } from "#src/text-plain.ts";
import { xlsxParser } from "#src/xlsx.ts";

/**
 * Every parser the parse worker registers, one per media type; each lives in its own file. The
 * sandbox keys them by media type and refuses a second parser for one type.
 */
export const BUILT_IN_PARSERS: readonly ParserPort[] = [
  textPlainParser,
  markdownParser,
  csvParser,
  pdfParser,
  docxParser,
  xlsxParser,
];
