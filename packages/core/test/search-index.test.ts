import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { normaliseToken, VECTOR_SHARD_CAPACITY } from "#src/search-index.ts";

describe("normaliseToken", () => {
  test("applies NFKC and lowercase", () => {
    expect(normaliseToken("ＩＳＭ-１２３４")).toBe("ism-1234");
    expect(normaliseToken("Café")).toBe("café");
    expect(normaliseToken("ﬁle")).toBe("file");
    expect(normaliseToken("ESSENTIAL")).toBe("essential");
  });

  test("lowercases but does not case-fold (decision 0006): ß and final sigma stay as written", () => {
    expect(normaliseToken("STRASSE")).toBe("strasse");
    expect(normaliseToken("Straße")).toBe("straße");
    expect(normaliseToken("ΟΔΟΣ")).toBe("οδος");
    expect(normaliseToken("οδοσ")).toBe("οδοσ");
  });

  test("replaces lone surrogates, so its output is always well-formed", () => {
    expect(normaliseToken("a\uD800b")).toBe("a�b");
    expect(normaliseToken("\uDC00")).toBe("�");
  });

  test("is idempotent and its output is in NFKC, for any string", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 30 }), (token) => {
        const once = normaliseToken(token);
        expect(normaliseToken(once)).toBe(once);
        expect(once.normalize("NFKC")).toBe(once);
        expect(once.isWellFormed()).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });
});

test("vector shards hold 4,096 vectors (BUILD-SPEC, Encryption formats)", () => {
  expect(VECTOR_SHARD_CAPACITY).toBe(4096);
});
