import {
  byCodeUnit,
  TierDefault,
  TUNING_TARGETS,
  type TuningCell,
  type TuningPick,
  type TuningReason,
  type TuningResult,
} from "@aa/core";

/** What a pick reads of a tuning run. */
export type TuningCells = Pick<TuningResult, "dryRun" | "cells">;

const falseEffective = (cell: TuningCell) => cell.metrics["false-effective"] ?? null;
const precision = (cell: TuningCell) => cell.metrics["citation-precision"] ?? null;
const agreement = (cell: TuningCell) => cell.metrics["outcome-agreement"] ?? null;

/**
 * Why `cell` cannot be the default: the PRD's targets, and the release rule against the default
 * in force when it was recorded (never worse on false Effective rate or citation precision).
 */
export function reasonsAgainst(cell: TuningCell, current: TierDefault): TuningReason[] {
  const reasons: TuningReason[] = [];
  const fe = falseEffective(cell);
  const cp = precision(cell);
  const gaps = cell.metrics["control-gap-recall"] ?? null;
  if (fe === null) reasons.push("false-effective-not-measured");
  else if (fe >= TUNING_TARGETS.falseEffectiveBelow) reasons.push("false-effective-over-target");
  if (gaps !== null && gaps < TUNING_TARGETS.gapRecallAtLeast) {
    reasons.push("gap-recall-under-target");
  }
  if (cp === null) reasons.push("nothing-cited");
  if (cell.unsupportedEffective > 0) reasons.push("unsupported-effective");
  const release = current.recorded;
  if (release !== null && fe !== null && fe > release.falseEffective) {
    reasons.push("worse-than-release-false-effective");
  }
  if (release !== null && cp !== null && cp < release.citationPrecision) {
    reasons.push("worse-than-release-citation-precision");
  }
  return reasons;
}

/** Higher first, an unmeasured value last. */
const desc = (a: number | null, b: number | null) => (b ?? -1) - (a ?? -1);

/** Fewest false Effective, then best citation precision, then best agreement; then by name. */
const byRank = (a: TuningCell, b: TuningCell) =>
  (falseEffective(a) ?? 1) - (falseEffective(b) ?? 1) ||
  desc(precision(a), precision(b)) ||
  desc(agreement(a), agreement(b)) ||
  byCodeUnit(a.label, b.label) ||
  byCodeUnit(a.prompt, b.prompt);

const metricText = (value: number | null) => (value === null ? "n/a" : String(value));

function recordedDefault(cell: TuningCell): TierDefault {
  const fe = falseEffective(cell) ?? 0;
  const cp = precision(cell) ?? 0;
  return TierDefault.parse({
    tier: cell.tier,
    mode: "model",
    model: cell.model,
    prompt: cell.prompt,
    status: "recorded",
    basis: `${cell.label} on ${cell.prompt}: false Effective ${fe}, citation precision ${cp}, agreement ${metricText(agreement(cell))}`,
    recorded: { falseEffective: fe, citationPrecision: cp },
  });
}

const rulesOnly = (current: TierDefault): TierDefault => ({
  ...current,
  mode: "rules-only",
  model: null,
  status: "recorded",
  basis: "No candidate met the targets on the synthetic pack: rules-only until one does",
  recorded: null,
});

/**
 * Each tier's default from a tuning run (P5-T6). The best candidate that meets every target and
 * is not worse than the release becomes the default. When candidates ran but none qualified, a
 * recorded default stays (the release is blocked instead) and a provisional one falls back to
 * rules-only. A dry run, or a tier with no candidate, keeps the default in force: a stand-in
 * model's answers justify nothing.
 */
export function pickDefaults(run: TuningCells, current: readonly TierDefault[]): TuningPick[] {
  return current.map((inForce) => {
    const candidates = run.cells.filter((cell) => cell.tier === inForce.tier);
    const weighed = candidates.map((cell) => ({ cell, reasons: reasonsAgainst(cell, inForce) }));
    const considered = weighed.map(({ cell, reasons }) => ({
      label: cell.label,
      prompt: cell.prompt,
      reasons,
    }));
    const [best] = weighed
      .filter(({ reasons }) => reasons.length === 0)
      .map(({ cell }) => cell)
      .sort(byRank);
    const keep = run.dryRun || candidates.length === 0;
    const chosen = keep
      ? inForce
      : best !== undefined
        ? recordedDefault(best)
        : inForce.status === "recorded"
          ? inForce
          : rulesOnly(inForce);
    return { tier: inForce.tier, default: chosen, considered };
  });
}
