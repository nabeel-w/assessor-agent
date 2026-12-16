import { describe, expect, test } from "bun:test";
import { normaliseQuote } from "@aa/core";
import fc from "fast-check";
import { findQuote, normaliseWithOrigin } from "#src/quote.ts";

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

describe("findQuote", () => {
  test("finds any piece of the text, however its whitespace is written, at exact offsets", () => {
    fc.assert(
      fc.property(spacey, fc.nat(), fc.nat(), fc.boolean(), (text, a, b, respace) => {
        const [from, to] = [a % (text.length + 1), b % (text.length + 1)].sort((x, y) => x - y);
        const piece = text.slice(from, to);
        if (normaliseQuote(piece).length === 0) return;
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
});
