import { describe, expect, test } from "bun:test";
import { TIER_DEFAULTS, TierDefault } from "@aa/core";
import { runProgram } from "./run-aa.ts";

/** `aa model defaults` (P5-T6): each tier's recommendation, read from the one shipped table. */

describe("aa model defaults", () => {
  test("prints every hardware tier with its setup, status and basis, and needs no engagement", async () => {
    const run = await runProgram({}, ["model", "defaults"]);
    expect(run).toMatchObject({ code: 0, stderr: "" });
    for (const choice of TIER_DEFAULTS) {
      expect(run.stdout).toContain(choice.tier);
      expect(run.stdout).toContain(`(${choice.status}): ${choice.basis}`);
    }
    expect(run.stdout).toContain("weak-laptop rules only");
  });

  test("--json prints the table itself", async () => {
    const run = await runProgram({}, ["model", "defaults", "--json"]);
    expect(run.code).toBe(0);
    const printed = TierDefault.array().parse(JSON.parse(run.stdout));
    expect(printed).toEqual([...TIER_DEFAULTS]);
  });
});
