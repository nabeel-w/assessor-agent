import { join, resolve } from "node:path";
import type { MediaType } from "@aa/core";
import { writeXlsx } from "hucre";
import { MEDIA } from "#src/media-types.ts";
import {
  CSV_SOURCE,
  DOCX_ENTRIES,
  IMAGE_LINES,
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
import { drawText, encodePng, encodeTiff } from "./text-image.ts";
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
  "sample.png": () => encodePng(drawText(IMAGE_LINES)),
  "sample.tif": () => encodeTiff(drawText(IMAGE_LINES)),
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

/**
 * A golden fixture and the media type it is claimed as. Only the type: no leaf parser leaves this
 * package except behind the registered parsers' checks; tests in it find the leaf with `leafFor`.
 */
export interface Golden {
  readonly file: string;
  readonly mediaType: MediaType;
}

/**
 * The golden fixtures: each, claimed as its leaf's media type, parses through the registered
 * parsers (sniffing, and for DOCX and XLSX the zip checks and the canonical copy) to
 * `<file>.golden.json`.
 */
export const GOLDEN: readonly Golden[] = [
  { file: "sample.txt", mediaType: MEDIA.text },
  { file: "sample.md", mediaType: MEDIA.markdown },
  { file: "sample.csv", mediaType: MEDIA.csv },
  { file: "sample.pdf", mediaType: MEDIA.pdf },
  { file: "sample.docx", mediaType: MEDIA.docx },
  { file: "sample.xlsx", mediaType: MEDIA.xlsx },
];

/**
 * The golden fixtures read by OCR: each parses, with the OCR pack's leaves registered, to
 * `<file>.golden.json` (ocr.test.ts).
 */
export const OCR_GOLDEN: readonly Golden[] = [
  { file: "sample.png", mediaType: MEDIA.png },
  { file: "sample.tif", mediaType: MEDIA.tiff },
];

/**
 * Inputs fuzzing found, kept as found (they cannot be regenerated): each is a mutated copy of a
 * synthetic fixture. `pdf-unawaited-prefetch.pdf` makes PDF.js reject a page prefetch it never
 * awaits, so it must fail as unreadable.
 */
export const PDF_UNAWAITED_PREFETCH = "regressions/pdf-unawaited-prefetch.pdf";

export const goldenPath = (file: string) => join(FIXTURES_DIR, `${file}.golden.json`);

export const readFixture = async (file: string) =>
  new Uint8Array(await Bun.file(join(FIXTURES_DIR, file)).arrayBuffer());
