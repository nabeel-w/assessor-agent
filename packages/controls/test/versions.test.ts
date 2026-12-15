import { describe, expect, test } from "bun:test";
import { IsmVersion } from "@aa/core";
import fc from "fast-check";
import { compareIsmVersions } from "#src/index.ts";

const pad = (n: number) => String(n).padStart(2, "0");

/** Any valid ISM version, as its date parts (day 0 meaning no day) and its text. */
const version = fc
  .tuple(fc.integer({ min: 1990, max: 2099 }), fc.integer({ min: 1, max: 12 }), fc.nat(31))
  .map(([y, m, d]) => ({
    parts: [y, m, d],
    text: IsmVersion.parse(d === 0 ? `${y}.${pad(m)}` : `${y}.${pad(m)}.${pad(d)}`),
  }));

const tupleOrder = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

describe("compareIsmVersions", () => {
  test("orders releases by date, a month before any day in it", () => {
    expect(["2027.03", "2026.12.10", "2026.12", "2026.06.18"].sort(compareIsmVersions)).toEqual([
      "2026.06.18",
      "2026.12",
      "2026.12.10",
      "2027.03",
    ]);
  });

  test("agrees with the order of the date parts", () => {
    fc.assert(
      fc.property(version, version, (a, b) => {
        expect(Math.sign(compareIsmVersions(a.text, b.text))).toBe(
          Math.sign(tupleOrder(a.parts, b.parts)),
        );
      }),
    );
  });
});
