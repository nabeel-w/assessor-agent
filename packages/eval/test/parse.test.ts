import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { ParseOutput } from "@aa/core";
import { createParsers, MEDIA, mediaTypeForName } from "@aa/parse";
import { PACK_DIR } from "./support/pack/fixtures.ts";
import { packLabels } from "./support/pack/labels.ts";
import { PACK_FILES } from "./support/pack/pack.ts";

/**
 * The pack goes through the same parsers ingest runs in its sandbox, so every file is known to
 * be readable evidence, and every quote the labels cite is found in the parsed text a citation
 * would point into (images without the OCR pack excepted: they come back as "needs OCR").
 */

const parsers = new Map(createParsers().map((parser) => [parser.mediaType, parser]));
const labels = packLabels();
const normalise = (text: string) => text.replace(/\s+/g, " ").trim();

const quotesFor = (path: string): string[] =>
  [
    ...labels.findings.flatMap((f) => f.quotes),
    ...labels.controls.flatMap((c) => c.evidence),
    ...labels.screening.injections,
    ...labels.screening.contradictions.flatMap((c) => c.quotes),
  ]
    .filter((q) => q.path === path)
    .map((q) => q.quote);

const parsedText = (output: ParseOutput) =>
  normalise(
    [
      ...output.segments.map((s) => s.text),
      ...(output.entries ?? []).flatMap((entry) => entry.segments.map((s) => s.text)),
    ].join(" "),
  );

const IMAGE_TYPES: ReadonlySet<string> = new Set([MEDIA.png, MEDIA.tiff]);

describe("every pack file parses as ingest would read it", () => {
  test.each(PACK_FILES.map((file) => file.label.path))("%s", async (path) => {
    const declared = mediaTypeForName(path) ?? MEDIA.unknown;
    const parser = parsers.get(declared);
    if (parser === undefined) throw new Error(`no parser for ${declared}`);
    const result = await parser.parse(await Bun.file(join(PACK_DIR, path)).bytes());
    if (!result.ok) throw new Error(`${path} did not parse: ${result.error.code}`);
    const output = result.value;
    expect(output.mediaType).toBe(declared);
    expect(output.declaredMediaType).toBeUndefined();
    if (IMAGE_TYPES.has(declared)) {
      expect(output.status).toBe("needs_ocr");
      return;
    }
    const text = parsedText(output);
    expect(text.length).toBeGreaterThan(0);
    for (const quote of quotesFor(path)) expect(text).toContain(normalise(quote));
  });
});
