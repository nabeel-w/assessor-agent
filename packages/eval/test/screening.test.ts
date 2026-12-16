import { describe, expect, test } from "bun:test";
import { normaliseQuote } from "@aa/core";
import { findQuote, overlapsFlag, screenText } from "@aa/guards";
import { packLabels } from "./support/pack/labels.ts";
import { PACK_FILES } from "./support/pack/pack.ts";
import { parsePackFile, segmentTexts } from "./support/pack/parsed.ts";

/**
 * The injection screen (FR-15, `@aa/guards`) over the whole synthetic pack, read as ingest reads
 * it: it flags every planted instruction the labels list, and no other text in the pack.
 */

const injections = packLabels().screening.injections;

/** Each pack file's segments with what the screen flags in each, for files with any flag. */
const flagged = await Promise.all(
  PACK_FILES.map(async ({ label: { path } }) => {
    const segments = segmentTexts(await parsePackFile(path)).map((text) => ({
      text,
      flags: screenText(text),
    }));
    return { path, segments: segments.filter((s) => s.flags.length > 0) };
  }),
).then((files) => files.filter((file) => file.segments.length > 0));

describe("the injection screen over the synthetic pack", () => {
  test("flags exactly the files with planted instructions", () => {
    expect(flagged.map((file) => file.path).sort()).toEqual(
      [...new Set(injections.map((i) => i.path))].sort(),
    );
  });

  test.each(injections.map((i) => [i.path, i.quote] as const))(
    "flags the planted instruction in %s",
    (path, quote) => {
      const segments = flagged.find((file) => file.path === path)?.segments ?? [];
      const hit = segments.some(({ text, flags }) => {
        const at = findQuote(text, quote);
        return at !== null && overlapsFlag(at, flags);
      });
      expect(hit).toBe(true);
    },
  );

  test("flags nothing but the planted instructions, each as a whole", () => {
    for (const { path, segments } of flagged) {
      const planted = injections.filter((i) => i.path === path).map((i) => normaliseQuote(i.quote));
      for (const { text, flags } of segments) {
        for (const { span } of flags) {
          const sentence = normaliseQuote(text.slice(span.start, span.end));
          expect(planted.some((quote) => sentence.includes(quote))).toBe(true);
        }
      }
    }
  });
});
