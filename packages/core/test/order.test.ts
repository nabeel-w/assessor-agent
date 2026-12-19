import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { byCodeUnit } from "#src/index.ts";

describe("byCodeUnit", () => {
  test("orders where locale collation would not (#130)", () => {
    // ICU ignores U+0000 and folds case at its first level, so these compare equal there.
    expect(byCodeUnit("a\u0000bc", "ab\u0000c")).toBeLessThan(0);
    expect(["b", "B", "a", "A"].sort(byCodeUnit)).toEqual(["A", "B", "a", "b"]);
  });

  test("is a total order that agrees with < and ===", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const order = byCodeUnit(a, b);
        expect(order === 0).toBe(a === b);
        expect(order < 0).toBe(a < b);
        expect(Math.sign(byCodeUnit(b, a))).toBe(-Math.sign(order) || 0);
      }),
    );
  });

  test("sorts the same whatever the input order", () => {
    fc.assert(
      fc.property(fc.array(fc.string()), (values) => {
        const sorted = [...values].sort(byCodeUnit);
        expect([...values].reverse().sort(byCodeUnit)).toEqual(sorted);
      }),
    );
  });
});
