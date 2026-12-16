import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { distribution, ratio, ratioOf } from "#src/metrics/stats.ts";

describe("ratio", () => {
  test("is null with nothing to count, and rounded to six places", () => {
    expect(ratio(0, 0)).toEqual({ hits: 0, total: 0, value: null });
    expect(ratio(1, 3)).toEqual({ hits: 1, total: 3, value: 0.333333 });
    expect(ratioOf([1, 2, 3, 4], (n) => n % 2 === 0)).toEqual({ hits: 2, total: 4, value: 0.5 });
  });
});

describe("distribution", () => {
  test("uses nearest-rank percentiles", () => {
    expect(distribution([])).toBeNull();
    const values = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(distribution(values)).toEqual({ count: 20, mean: 10.5, p50: 10, p95: 19, max: 20 });
    expect(distribution([7])).toEqual({ count: 1, mean: 7, p50: 7, p95: 7, max: 7 });
  });

  test("orders its statistics for any measurements", () => {
    fc.assert(
      fc.property(fc.array(fc.nat({ max: 10_000_000 }), { minLength: 1 }), (values) => {
        const stats = distribution(values);
        expect(stats).not.toBeNull();
        if (stats === null) return;
        expect(stats.count).toBe(values.length);
        expect(stats.p50).toBeLessThanOrEqual(stats.p95);
        expect(stats.p95).toBeLessThanOrEqual(stats.max);
        expect(stats.max).toBe(Math.max(...values));
        expect(stats.mean).toBeLessThanOrEqual(stats.max);
        expect(stats.mean).toBeGreaterThanOrEqual(Math.min(...values) - 1e-6);
      }),
    );
  });
});
