/** @aa/parse: file-type detection, parsers (PDF, DOCX, XLSX, email, text, images, zip), positions. */
export { csvParser, TEXT_CSV } from "#src/csv.ts";
export { DOCX, docxParser } from "#src/docx.ts";
export { markdownParser, TEXT_MARKDOWN } from "#src/markdown.ts";
export { MAX_PDF_PAGES, PDF, pdfParser } from "#src/pdf.ts";
export { BUILT_IN_PARSERS } from "#src/registry.ts";
export { TEXT_PLAIN, textPlainParser } from "#src/text-plain.ts";
export { XLSX, xlsxParser } from "#src/xlsx.ts";
