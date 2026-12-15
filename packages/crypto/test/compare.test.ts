import { expect, test } from "bun:test";
import fc from "fast-check";
import { constantTimeEqual } from "#src/compare.ts";
import { toHex } from "./support/bytes.ts";

test("equal bytes compare equal; any difference or other length does not", () => {
  expect(constantTimeEqual(new Uint8Array(0), new Uint8Array(0))).toBe(true);
  expect(constantTimeEqual(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 3))).toBe(true);
  expect(constantTimeEqual(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4))).toBe(false);
  expect(constantTimeEqual(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2))).toBe(false);
  expect(constantTimeEqual(Uint8Array.of(1, 2), Uint8Array.of(1, 2, 3))).toBe(false);
});

test("agrees with plain equality on any input", () => {
  const bytes = fc.uint8Array({ maxLength: 64 });
  fc.assert(
    fc.property(bytes, bytes, (a, b) => {
      expect(constantTimeEqual(a, b)).toBe(toHex(a) === toHex(b));
      expect(constantTimeEqual(a, a.slice())).toBe(true);
    }),
    { numRuns: 1000 },
  );
});
