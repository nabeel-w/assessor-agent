import { join, resolve } from "node:path";
import type { ParserPort } from "@aa/core";
import { csvParser } from "#src/csv.ts";
import { docxParser } from "#src/docx.ts";
import { markdownParser } from "#src/markdown.ts";
import { pdfParser } from "#src/pdf.ts";
import { textPlainParser } from "#src/text-plain.ts";
import { xlsxParser } from "#src/xlsx.ts";

/** The committed golden fixtures (synthetic) and the parser each one is for. */
export const FIXTURES_DIR = resolve(import.meta.dir, "..", "fixtures");

export interface Fixture {
  readonly file: string;
  readonly parser: ParserPort;
}

export const FIXTURES: readonly Fixture[] = [
  { file: "sample.txt", parser: textPlainParser },
  { file: "sample.md", parser: markdownParser },
  { file: "sample.csv", parser: csvParser },
  { file: "sample.pdf", parser: pdfParser },
  { file: "sample.docx", parser: docxParser },
  { file: "sample.xlsx", parser: xlsxParser },
];

/**
 * Inputs fuzzing found, kept as found (they cannot be regenerated): each is a mutated copy of a
 * synthetic fixture. `pdf-unawaited-prefetch.pdf` makes PDF.js reject a page prefetch it never
 * awaits.
 */
export const PDF_UNAWAITED_PREFETCH = "regressions/pdf-unawaited-prefetch.pdf";

export const goldenPath = (file: string) => join(FIXTURES_DIR, `${file}.golden.json`);

export const readFixture = async (file: string) =>
  new Uint8Array(await Bun.file(join(FIXTURES_DIR, file)).arrayBuffer());
