import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { clamp, listWindow } from "#src/review/window.ts";

describe("listWindow", () => {
  test("shows the first screenful at the start", () => {
    expect(listWindow(1500, 0, 20, 0)).toEqual({ top: 0, end: 20 });
  });

  test("scrolls a row at a time to keep the cursor in view", () => {
    expect(listWindow(1500, 20, 20, 0)).toEqual({ top: 1, end: 21 });
    expect(listWindow(1500, 5, 20, 10)).toEqual({ top: 5, end: 25 });
    expect(listWindow(1500, 12, 20, 5)).toEqual({ top: 5, end: 25 });
  });

  test("ends at the last row and copes with a short list or a tiny height", () => {
    expect(listWindow(1500, 1499, 20, 0)).toEqual({ top: 1480, end: 1500 });
    expect(listWindow(5, 4, 20, 3)).toEqual({ top: 0, end: 5 });
    expect(listWindow(0, 0, 20, 0)).toEqual({ top: 0, end: 0 });
    expect(listWindow(10, 3, 0, 0)).toEqual({ top: 3, end: 4 });
  });

  test("always holds the cursor and never more rows than fit", () => {
    const input = fc
      .record({ total: fc.integer({ min: 1, max: 5000 }), height: fc.integer({ min: 1, max: 80 }) })
      .chain(({ total, height }) =>
        fc.record({
          total: fc.constant(total),
          height: fc.constant(height),
          cursor: fc.integer({ min: 0, max: total - 1 }),
          top: fc.integer({ min: -10, max: total + 10 }),
        }),
      );
    fc.assert(
      fc.property(input, ({ total, height, cursor, top }) => {
        const window = listWindow(total, cursor, height, top);
        expect(window.top).toBeLessThanOrEqual(cursor);
        expect(window.end).toBeGreaterThan(cursor);
        expect(window.end - window.top).toBeLessThanOrEqual(height);
        expect(window.end - window.top).toBe(Math.min(height, total));
      }),
    );
  });

  test("clamp", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, -1)).toBe(0);
  });
});
