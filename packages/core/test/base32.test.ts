import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { base32, fromBase32 } from "#src/base32.ts";

const utf8 = (text: string) => new TextEncoder().encode(text);

describe("base32", () => {
  test("matches RFC 4648, section 10, in lowercase without padding", () => {
    const vectors = ["", "my", "mzxq", "mzxw6", "mzxw6yq", "mzxw6ytb", "mzxw6ytboi"];
    for (const [n, expected] of vectors.entries()) {
      expect(base32(utf8("foobar".slice(0, n)))).toBe(expected);
      expect(fromBase32(expected)).toEqual(utf8("foobar".slice(0, n)));
    }
  });

  test("round-trips any bytes, and every encoding is in the lowercase alphabet", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), (bytes) => {
        const text = base32(bytes);
        expect(text).toMatch(/^[a-z2-7]*$/);
        expect(fromBase32(text)).toEqual(bytes);
      }),
    );
  });

  test.each(["a", "abc", "abcdef", "MY", "my=", "m1", "mz", "my "])(
    "fromBase32 refuses %p, which base32 never produces",
    (text) => expect(fromBase32(text)).toBeNull(),
  );
});
