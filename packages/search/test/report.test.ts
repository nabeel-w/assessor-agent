import { describe, expect, test } from "bun:test";
import { ChunkId, EvidenceFileId, MAX_MORE_EXCERPTS } from "@aa/core";
import { EXCERPT_CONTEXT } from "#src/excerpt.ts";
import { searchHit } from "#src/report.ts";

/** Synthetic evidence only (guardrail 6). */
const filler = (words: number) => Array.from({ length: words }, () => "filler").join(" ");

function hitOn(text: string, words: readonly string[]) {
  const spans = words.map((word) => {
    const start = text.indexOf(word);
    return { start, end: start + word.length };
  });
  const chunk = { id: ChunkId.generate(), fileId: EvidenceFileId.generate(), text, tokens: 1 };
  return searchHit({ chunk, score: 1, spans }, "policies/patching.docx");
}

describe("searchHit", () => {
  test("a later span far from the first gets its own excerpt", () => {
    const text = `Patching is weekly. ${filler(60)} Exceptions need approval. ${filler(5)}`;
    const hit = hitOn(text, ["Patching", "Exceptions"]);
    expect(hit.excerpt).toStartWith("Patching is weekly.");
    expect(hit.moreExcerpts).toHaveLength(1);
    expect(hit.moreExcerpts?.[0]).toContain("Exceptions need approval.");
  });

  test("spans the first excerpt already shows get none, and only a few are added", () => {
    expect(hitOn("Patching and exceptions.", ["Patching", "exceptions"]).moreExcerpts).toBe(
      undefined,
    );
    const gap = filler(Math.ceil(EXCERPT_CONTEXT / 3));
    const words = ["w0", "w1", "w2", "w3", "w4", "w5"];
    const text = words.map((word) => `${word} ${gap}`).join(" ");
    expect(hitOn(text, words).moreExcerpts).toHaveLength(MAX_MORE_EXCERPTS);
  });
});
