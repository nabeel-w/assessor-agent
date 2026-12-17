import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { normaliseToken } from "@aa/core";
import fc from "fast-check";
import { MAX_TOKEN_CHARS, tokenise } from "#src/tokenise.ts";

const FIXTURES = join(import.meta.dir, "fixtures");
const texts = (input: string) => tokenise(input).map((token) => token.text);

describe("tokenise", () => {
  test("keeps ISM ids as one token, whatever the dash or width", () => {
    expect(texts("ISM-1234 ism–0421 ISM—0001 ISM1690 ＩＳＭ－１２３４")).toEqual([
      "ism-1234",
      "ism-0421",
      "ism-0001",
      "ism-1690",
      "ism-1234",
    ]);
    // Not an id: five digits, or letters before ISM.
    expect(texts("ISM-12345 XISM-1234")).toEqual(["ism", "12345", "xism", "1234"]);
  });

  test("keeps dotted acronyms as one token without their dots", () => {
    expect(texts("the U.S. and U.S.A, e.g. MFA")).toEqual(["the", "us", "and", "usa", "eg", "mfa"]);
    // Single letters before a file extension are not an acronym.
    expect(texts("a.txt")).toEqual(["a", "txt"]);
  });

  test("keeps version numbers and dotted numbers as one token, dropping a leading v", () => {
    expect(texts("TLS 1.3, v2.0.1 and 10.0.0.1.")).toEqual([
      "tls",
      "1.3",
      "2.0.1",
      "and",
      "10.0.0.1",
    ]);
  });

  test("splits hyphenated and apostrophised words, and lowercases with NFKC", () => {
    expect(texts("AES-256 multi-factor don't ﬁle Café")).toEqual([
      "aes",
      "256",
      "multi",
      "factor",
      "don",
      "t",
      "file",
      "café",
    ]);
  });

  test("gives spans in the original text, even where NFKC changed its length", () => {
    const text = "x ＩＳＭ－１２３４ ﬁle é";
    const tokens = tokenise(text);
    expect(tokens.map((token) => text.slice(token.start, token.end))).toEqual([
      "x",
      "ＩＳＭ－１２３４",
      "ﬁle",
      "é",
    ]);
  });

  test("cuts long tokens to MAX_TOKEN_CHARS code points", () => {
    const [token] = tokenise("😀".repeat(100));
    expect(token).toBeUndefined();
    const [long] = tokenise("a".repeat(100));
    expect(long?.text).toBe("a".repeat(MAX_TOKEN_CHARS));
    expect(long?.end).toBe(100);
  });

  test("tokenises the synthetic policy to its golden tokens", async () => {
    const text = await Bun.file(join(FIXTURES, "policy.txt")).text();
    const tokens = tokenise(text).map((token) => [token.text, text.slice(token.start, token.end)]);
    expect(tokens).toEqual(await Bun.file(join(FIXTURES, "policy.tokens.golden.json")).json());
  });

  test("never throws, and gives ordered, non-empty, normalised tokens inside the text", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 200 }), (text) => {
        let last = 0;
        for (const token of tokenise(text)) {
          // Tokens from one code point that NFKC expands (⅐ is 1⁄7) share its span.
          expect(token.start).toBeGreaterThanOrEqual(last);
          expect(token.end).toBeGreaterThan(token.start);
          expect(token.end).toBeLessThanOrEqual(text.length);
          expect(token.text.length).toBeGreaterThan(0);
          expect(normaliseToken(token.text)).toBe(token.text);
          last = token.start;
        }
      }),
      { numRuns: 2000 },
    );
  });

  test("gives the tokens of one expanded code point that code point's span", () => {
    expect(tokenise("x ⅐")).toEqual([
      { text: "x", start: 0, end: 1 },
      { text: "1", start: 2, end: 3 },
      { text: "7", start: 2, end: 3 },
    ]);
  });

  test("finds each token again when its own span is tokenised", () => {
    const alphabet = fc.constantFrom(..."aZ9 .-_'ISM0123é́ﬁＩ１".split(""));
    fc.assert(
      fc.property(fc.string({ unit: alphabet, maxLength: 60 }), (text) => {
        for (const token of tokenise(text)) {
          expect(texts(text.slice(token.start, token.end))).toEqual([token.text]);
        }
      }),
      { numRuns: 2000 },
    );
  });
});
