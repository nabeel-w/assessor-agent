import {
  err,
  fromPromise,
  fromThrowable,
  ok,
  PARSE_LIMITS,
  type ParsedSegment,
  type Result,
} from "@aa/core";
import type { PDFDocumentProxy } from "unpdf/pdfjs";
import { PARSE_ERRORS, toUnreadable } from "#src/errors.ts";
import { type LeafParser, PASS_THROUGH_GUARD } from "#src/leaf.ts";
import { splitLines } from "#src/lines.ts";
import { MEDIA } from "#src/media-types.ts";
import { blockSegments } from "#src/text/blocks.ts";

/**
 * PDF.js options. `isEvalSupported: false` is a spec rule; the PDF.js build inside unpdf 3.1.0
 * has no eval path left, so it is kept for any later build. No font, CMap or WASM location is
 * given and worker fetches are off, so nothing is ever fetched; system fonts and font faces are
 * off; PDF.js logs errors only (its warnings would go to stdout, the sandbox's reply channel).
 */
export const PDFJS_OPTIONS = {
  isEvalSupported: false,
  useWorkerFetch: false,
  useSystemFonts: false,
  disableFontFace: true,
  useWasm: false,
  isOffscreenCanvasSupported: false,
  isImageDecoderSupported: false,
  enableXfa: false,
  verbosity: 0,
} as const;

/** One page's text: PDF.js text items in order, with a line break wherever PDF.js ends a line. */
async function pageText(pdf: PDFDocumentProxy, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  try {
    const content = await page.getTextContent();
    return content.items
      .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""))
      .join("");
  } finally {
    page.cleanup();
  }
}

async function pageTexts(pdf: PDFDocumentProxy): Promise<Result<string[]>> {
  // Hard limit before any page is read (BUILD-SPEC, Parser isolation: 5,000 PDF pages).
  if (pdf.numPages > PARSE_LIMITS.maxPdfPages) return err(PARSE_ERRORS.limit);
  const texts: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    texts.push(await pageText(pdf, pageNumber));
  }
  return ok(texts);
}

/**
 * Opens the document, reads every page's text, and always destroys the document. PDF.js takes
 * ownership of the buffer it is given and refuses a Node Buffer, so it gets a plain copy.
 */
async function readPages(bytes: Uint8Array): Promise<Result<string[]>> {
  const { getDocument } = await import("unpdf/pdfjs");
  const open = fromThrowable(getDocument, toUnreadable);
  const opening = open({ ...PDFJS_OPTIONS, data: new Uint8Array(bytes) });
  if (!opening.ok) return opening;
  const task = opening.value;
  try {
    const opened = await fromPromise(task.promise, toUnreadable);
    if (!opened.ok) return opened;
    const read = await fromPromise(pageTexts(opened.value), toUnreadable);
    return read.ok ? read.value : read;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/**
 * PDF through the PDF.js build that unpdf ships (imported as `unpdf/pdfjs`; unpdf's own entry
 * resolves `pdfjs-dist` with `import.meta.resolve`, which the compiled binary's bytecode build
 * rejects). PDF.js is loaded on first use, so only the parse worker pays for it. Per page, one
 * segment per block of lines, with the page number and the block's line range within the page.
 *
 * On opening a document PDF.js prefetches the page dictionaries under the page tree's root and
 * never awaits them (`Catalog.getPageDict`), so a damaged one rejects with nobody to see it, and
 * the text read may be missing pages. That rejection is reported in the tick after the parse
 * settles; the walk's guard (the sandbox's `failOnStrayRejection` in the parse child) waits for
 * it and fails this PDF as unreadable. Inside an archive or a message that is this entry's
 * `failed` status alone; its siblings are untouched.
 */
export const pdfParser: LeafParser = {
  mediaType: MEDIA.pdf,
  async parse(bytes, ctx) {
    const guard = ctx?.guard ?? PASS_THROUGH_GUARD;
    const pages = await guard(() => readPages(bytes), PARSE_ERRORS.unreadable);
    if (!pages.ok) return pages;
    const segments: ParsedSegment[] = pages.value.flatMap((text, i) =>
      blockSegments(splitLines(text)).map((segment) => ({ ...segment, page: i + 1 })),
    );
    return ok({ mediaType: MEDIA.pdf, segments });
  },
};
