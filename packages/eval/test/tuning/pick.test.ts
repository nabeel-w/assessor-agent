import { describe, expect, test } from "bun:test";
import {
  type HardwareTier,
  PromptVersion,
  TIER_DEFAULTS,
  TierDefault,
  TUNING_TARGETS,
  type TuningCell,
} from "@aa/core";
import { pickDefaults, reasonsAgainst } from "#src/tuning/pick.ts";

/** P5-T6: the default per tier follows the PRD's targets and the release rule, nothing else. */

const P1 = PromptVersion.parse("propose@1");
const P2 = PromptVersion.parse("propose@2");

/** A cell meeting every target unless `more` says otherwise. */
const cell = (
  label: string,
  tier: HardwareTier,
  metrics: TuningCell["metrics"] = {},
  more: Partial<TuningCell> = {},
): TuningCell => ({
  label,
  tier,
  provider: "llama-cpp",
  model: `${label}-model`,
  serverVersion: "b9999",
  prompt: P1,
  metrics: {
    "outcome-agreement": 0.8,
    "false-effective": 0,
    "citation-precision": 0.9,
    "control-gap-recall": 1,
    ...metrics,
  },
  unsupportedEffective: 0,
  ...more,
});

const inForce = (tier: HardwareTier) => TIER_DEFAULTS.find((d) => d.tier === tier) as TierDefault;
const recorded = (tier: HardwareTier, falseEffective: number, citationPrecision: number) =>
  TierDefault.parse({
    ...inForce(tier),
    model: "released-model",
    status: "recorded",
    recorded: { falseEffective, citationPrecision },
  });

const pickFor = (tier: HardwareTier, cells: TuningCell[], current = TIER_DEFAULTS) =>
  pickDefaults({ dryRun: false, cells }, current).find((p) => p.tier === tier);

describe("reasonsAgainst", () => {
  test("a cell meeting every target has no reason against it", () => {
    expect(reasonsAgainst(cell("a", "laptop"), inForce("laptop"))).toEqual([]);
  });

  test("each missed target is named", () => {
    const fe = TUNING_TARGETS.falseEffectiveBelow;
    const missed = cell(
      "a",
      "laptop",
      { "false-effective": fe, "control-gap-recall": 0.89, "citation-precision": null },
      { unsupportedEffective: 1 },
    );
    expect(reasonsAgainst(missed, inForce("laptop"))).toEqual([
      "false-effective-over-target",
      "gap-recall-under-target",
      "nothing-cited",
      "unsupported-effective",
    ]);
    const unmeasured = cell("a", "laptop", { "false-effective": null });
    expect(reasonsAgainst(unmeasured, inForce("laptop"))).toEqual(["false-effective-not-measured"]);
  });

  test("worse than the release on false Effective or citation precision is refused", () => {
    const release = recorded("laptop", 0, 0.95);
    expect(reasonsAgainst(cell("a", "laptop"), release)).toEqual([
      "worse-than-release-citation-precision",
    ]);
    const releaseZero = recorded("laptop", 0, 0.5);
    expect(reasonsAgainst(cell("a", "laptop"), releaseZero)).toEqual([]);
    const loose = TierDefault.parse({
      ...release,
      recorded: { falseEffective: 0, citationPrecision: 0.5 },
    });
    const worse = cell("b", "laptop", { "false-effective": 0.005 });
    expect(reasonsAgainst(worse, loose)).toEqual(["worse-than-release-false-effective"]);
  });
});

describe("pickDefaults", () => {
  test("the best qualifying cell becomes the tier's recorded default, with its metrics", () => {
    const cells = [
      cell("fewer-citations", "laptop", { "citation-precision": 0.7 }),
      cell("best", "laptop", { "citation-precision": 0.95 }, { prompt: P2 }),
      cell("misses", "laptop", { "false-effective": 0.2, "citation-precision": 1 }),
      cell("other-tier", "gpu-server", { "citation-precision": 1 }),
    ];
    const pick = pickFor("laptop", cells);
    expect(pick?.default).toMatchObject({
      tier: "laptop",
      mode: "model",
      model: "best-model",
      prompt: "propose@2",
      status: "recorded",
      recorded: { falseEffective: 0, citationPrecision: 0.95 },
    });
    expect(pick?.default.basis).toContain("best on propose@2");
    expect(pick?.considered.map((c) => [c.label, c.reasons])).toEqual([
      ["fewer-citations", []],
      ["best", []],
      ["misses", ["false-effective-over-target"]],
    ]);
  });

  test("ties go to agreement, then to the label, so the pick is deterministic", () => {
    const cells = [
      cell("zeta", "laptop"),
      cell("alpha", "laptop"),
      cell("agrees", "laptop", { "outcome-agreement": 0.9 }),
    ];
    expect(pickFor("laptop", cells)?.default.model).toBe("agrees-model");
    expect(pickFor("laptop", cells.slice(0, 2))?.default.model).toBe("alpha-model");
  });

  test("with none qualifying, a provisional tier falls back to rules only", () => {
    const pick = pickFor("gpu-server", [cell("bad", "gpu-server", { "false-effective": 0.5 })]);
    expect(pick?.default).toMatchObject({ mode: "rules-only", model: null, status: "recorded" });
  });

  test("with none qualifying, a recorded default stays: the release is blocked instead", () => {
    const current = TIER_DEFAULTS.map((d) =>
      d.tier === "laptop" ? recorded("laptop", 0, 0.99) : d,
    );
    const pick = pickFor("laptop", [cell("worse", "laptop")], current);
    expect(pick?.default).toEqual(current[0] as TierDefault);
    expect(pick?.considered[0]?.reasons).toEqual(["worse-than-release-citation-precision"]);
  });

  test("a dry run, or a tier with no candidate, keeps every default in force", () => {
    const cells = [cell("great", "laptop", { "citation-precision": 1 })];
    const dry = pickDefaults({ dryRun: true, cells }, TIER_DEFAULTS);
    expect(dry.map((p) => p.default)).toEqual([...TIER_DEFAULTS]);
    expect(dry.find((p) => p.tier === "laptop")?.considered).toHaveLength(1);
    const real = pickDefaults({ dryRun: false, cells }, TIER_DEFAULTS);
    for (const tier of ["gpu-server", "weak-laptop", "hosted"] as const) {
      expect(real.find((p) => p.tier === tier)?.default).toEqual(inForce(tier));
    }
  });
});
