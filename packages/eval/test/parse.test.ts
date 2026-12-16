import { describe, expect, test } from "bun:test";
import { normaliseQuote, type ParseOutput } from "@aa/core";
import { packLabels } from "./support/pack/labels.ts";
import { PACK_FILES } from "./support/pack/pack.ts";
import { declaredType, IMAGE_TYPES, parsePackFile, segmentTexts } from "./support/pack/parsed.ts";

/**
 * The pack goes through the same parsers ingest runs in its sandbox, so every file is known to
 * be readable evidence, and every quote the labels cite is found in the parsed text a citation
 * would point into (images without the OCR pack excepted: they come back as "needs OCR").
 */

const labels = packLabels();

const quotesFor = (path: string): string[] =>
  [
    ...labels.findings.flatMap((f) => f.quotes),
    ...labels.controls.flatMap((c) => c.evidence),
    ...labels.screening.injections,
    ...labels.screening.contradictions.flatMap((c) => c.quotes),
  ]
    .filter((q) => q.path === path)
    .map((q) => q.quote);

const parsedText = (output: ParseOutput) => normaliseQuote(segmentTexts(output).join(" "));

describe("every pack file parses as ingest would read it", () => {
  test.each(PACK_FILES.map((file) => file.label.path))("%s", async (path) => {
    const declared = declaredType(path);
    const output = await parsePackFile(path);
    expect(output.mediaType).toBe(declared);
    expect(output.declaredMediaType).toBeUndefined();
    if (IMAGE_TYPES.has(declared)) {
      expect(output.status).toBe("needs_ocr");
      return;
    }
    const text = parsedText(output);
    expect(text.length).toBeGreaterThan(0);
    for (const quote of quotesFor(path)) expect(text).toContain(normaliseQuote(quote));
  });
});
