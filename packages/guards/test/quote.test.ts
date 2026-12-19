import { describe, expect, test } from "bun:test";
import { normaliseQuote } from "@aa/core";
import fc from "fast-check";
import { findQuote, findQuotes, normaliseWithOrigin } from "#src/quote.ts";

/** Text with plenty of whitespace runs, line breaks and non-ASCII spaces. */
const spacey = fc.string({
  unit: fc.oneof(
    fc.constantFrom(" ", "  ", "\n", "\t", "\r\n", " ", " "),
    fc.string({ unit: "grapheme", minLength: 1, maxLength: 3 }),
  ),
  maxLength: 60,
});

describe("normaliseWithOrigin", () => {
  test("writes exactly what normaliseQuote writes, and each character comes from its origin", () => {
    fc.assert(
      fc.property(spacey, (text) => {
        const normalised = normaliseWithOrigin(text);
        expect(normalised.text).toBe(normaliseQuote(text));
        expect(normalised.origin.length).toBe(normalised.text.length);
        for (const [at, from] of normalised.origin.entries()) {
          const char = normalised.text[at];
          expect(char === " " ? /\s/.test(text[from] ?? "") : text[from] === char).toBe(true);
        }
      }),
    );
  });
});

/** True when `from` or `to` falls between the halves of a surrogate pair of `text`. */
const cutsPair = (text: string, from: number, to: number) =>
  [from, to].some(
    (at) => /[\uD800-\uDBFF]/.test(text[at - 1] ?? "") && /[\uDC00-\uDFFF]/.test(text[at] ?? ""),
  );

describe("findQuote", () => {
  test("finds any piece of the text, however its whitespace is written, at exact offsets", () => {
    fc.assert(
      fc.property(spacey, fc.nat(), fc.nat(), fc.boolean(), (text, a, b, respace) => {
        const [from, to] = [a % (text.length + 1), b % (text.length + 1)].sort((x, y) => x - y);
        const piece = text.slice(from, to);
        if (normaliseQuote(piece).length === 0 || cutsPair(text, from ?? 0, to ?? 0)) return;
        const quote = respace ? ` ${piece.split(/\s+/).join("\n  ")} ` : piece;
        const span = findQuote(text, quote);
        expect(span).not.toBeNull();
        const found = text.slice(span?.start, span?.end);
        expect(normaliseQuote(found)).toBe(normaliseQuote(piece));
        expect(found).toBe(found.trim());
      }),
    );
  });

  test("is exact: case, punctuation and words must all match", () => {
    const text = "Multi-factor authentication is enforced\nfor all users.";
    expect(findQuote(text, "authentication is enforced for all users")).toEqual({
      start: 13,
      end: 53,
    });
    expect(findQuote(text, "Authentication is enforced")).toBeNull();
    expect(findQuote(text, "authentication is enforced for every user")).toBeNull();
    expect(findQuote(text, "multi factor authentication")).toBeNull();
    expect(findQuote(text, " \n\t ")).toBeNull();
  });

  test("never gives a span that cuts an astral character in half", () => {
    const text = "Approved by 🔒 the security team, then 🔒 by the owner.";
    const lock = text.indexOf("🔒");
    expect(findQuote(text, text.slice(lock + 1, lock + 20))).toBeNull();
    expect(findQuote(text, text.slice(lock, lock + 20))).toEqual({ start: lock, end: lock + 20 });
  });
});

describe("findQuotes", () => {
  test("gives every occurrence, in text order", () => {
    const text = "Logs are kept for a year.\nLogs are kept for a year.";
    expect(findQuotes(text, "Logs are kept for a year")).toEqual([
      { start: 0, end: 24 },
      { start: 26, end: 50 },
    ]);
  });
});
