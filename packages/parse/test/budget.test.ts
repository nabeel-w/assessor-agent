import { describe, expect, test } from "bun:test";
import { PARSE_LIMITS } from "@aa/core";
import { ExpansionBudget } from "#src/tree/budget.ts";

const limits = { ...PARSE_LIMITS, maxCompressionRatio: 100, ratioGraceBytes: 1_000 };

describe("ExpansionBudget", () => {
  test("holds the whole file to its ratio plus one grace, and to the total", () => {
    const budget = new ExpansionBudget(limits, 50);
    expect(budget.takeBytes(5_000)).toBe(true);
    expect(budget.takeBytes(1_001)).toBe(false);
    expect(budget.takeBytes(1_000)).toBe(true);
    expect(budget.takeBytes(1)).toBe(false);
    const big = new ExpansionBudget({ ...limits, maxTotalUncompressedBytes: 10 }, 1_000_000);
    expect(big.takeBytes(11)).toBe(false);
  });

  test("an entry within the ratio uses no grace; entries over it share one grace", () => {
    const budget = new ExpansionBudget(limits, 1_000_000);
    expect(budget.takeEntryRatio(100_000, 1_000)).toBe(true);
    expect(budget.takeEntryRatio(10_600, 100)).toBe(true);
    expect(budget.takeEntryRatio(10_401, 100)).toBe(false);
    expect(budget.takeEntryRatio(10_400, 100)).toBe(true);
    expect(budget.takeEntryRatio(10_001, 100)).toBe(false);
    expect(budget.takeEntryRatio(10_000, 100)).toBe(true);
  });
});
