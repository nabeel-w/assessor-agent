import { join, resolve } from "node:path";
import type { ParserPort } from "@aa/core";
import { writeXlsx } from "hucre";
import { csvParser } from "#src/csv.ts";
import { docxParser } from "#src/docx.ts";
import { markdownParser } from "#src/markdown.ts";
import { pdfParser } from "#src/pdf.ts";
import { textPlainParser } from "#src/text-plain.ts";
import { xlsxParser } from "#src/xlsx.ts";
import {
  CSV_SOURCE,
  DOCX_ENTRIES,
  MARKDOWN_SOURCE,
  PDF_PAGES,
  TEXT_SOURCE,
  XLSX_WORKBOOK,
} from "./fixture-sources.ts";
import {
  emptyDescriptorEntry,
  gapBeforeEndRecord,
  honestDocx,
  honestStreamedXlsx,
  secondEndRecord,
  twoZip64Fields,
} from "./hostile-zip.ts";
import { simplePdf } from "./pdf-writer.ts";
import { SAMPLE_TEXT, sampleEml, sampleMsg } from "./samples.ts";
import { buildZip, nestZip, storedZip } from "./zip-builder.ts";

const encode = (text: string) => new TextEncoder().encode(text);

export const FIXTURES_DIR = resolve(import.meta.dir, "..", "fixtures");

/**
 * The synthetic files committed under test/fixtures, each with the builder that makes it, for
 * this package's tests and for tests outside it that run them through the sandbox and the
 * compiled binary. fixtures.test.ts keeps each file equal to its builder, so the bytes on disk
 * always have a known, synthetic origin; make-fixtures.ts writes them.
 */
export const FIXTURES: Readonly<Record<string, () => Uint8Array | Promise<Uint8Array>>> = {
  "sample.txt": () => encode(TEXT_SOURCE),
  "sample.md": () => encode(MARKDOWN_SOURCE),
  "sample.csv": () => encode(CSV_SOURCE),
  "sample.pdf": () => simplePdf(PDF_PAGES),
  "sample.docx": () => storedZip(DOCX_ENTRIES),
  "sample.xlsx": () => writeXlsx(XLSX_WORKBOOK),
  "sample.eml": () =>
    sampleEml({ name: "note.txt", type: "text/plain", bytes: encode(SAMPLE_TEXT) }),
  "sample.msg": sampleMsg,
  "sample.zip": () =>
    buildZip([
      { name: "policy.txt", data: SAMPLE_TEXT },
      { name: "mail/evidence.msg", data: sampleMsg() },
      { name: "mail/forward.eml", data: sampleEml() },
      { name: "report.pdf", data: SAMPLE_TEXT },
      { name: "../escape.txt", data: SAMPLE_TEXT },
    ]),
  "bomb.zip": () => buildZip([{ name: "zeros.txt", data: new Uint8Array(40_000_000) }]),
  "too-deep.zip": () =>
    nestZip(buildZip([{ name: "deep.txt", data: SAMPLE_TEXT }]), "level.zip", 3),
  "honest.docx": honestDocx,
  "honest-streamed.xlsx": honestStreamedXlsx,
  "hostile-a-gap.docx": gapBeforeEndRecord,
  "hostile-b-zip64x2.docx": twoZip64Fields,
  "hostile-c-eocd.xlsx": secondEndRecord,
  "hostile-d-descriptor.xlsx": emptyDescriptorEntry,
  "documents.zip": async () =>
    buildZip([
      { name: "policy.docx", data: storedZip(DOCX_ENTRIES) },
      { name: "register.xlsx", data: await writeXlsx(XLSX_WORKBOOK) },
      { name: "hostile.xlsx", data: emptyDescriptorEntry() },
    ]),
};

/** A golden fixture and the leaf parser for its type. */
export interface Golden {
  readonly file: string;
  readonly parser: ParserPort;
}

/**
 * The golden fixtures: each, claimed as its leaf's media type, parses through the registered
 * parsers (sniffing, and for DOCX and XLSX the zip checks and the canonical copy) to
 * `<file>.golden.json`.
 */
export const GOLDEN: readonly Golden[] = [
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
