import type { VersionedPrompt } from "@aa/agent";
import {
  aaError,
  type EvalMetric,
  err,
  type MatrixEntryResult,
  ok,
  type Result,
  TIER_DEFAULTS,
  type TierDefault,
  type TuningCell,
  type TuningResult,
} from "@aa/core";
import { HEADLINE_METRICS } from "#src/headline.ts";
import { everyControlFailed } from "#src/matrix/failures.ts";
import { type MatrixOptions, runMatrix } from "#src/matrix/run.ts";
import { pickDefaults } from "#src/tuning/pick.ts";

export interface TuningOptions extends Omit<MatrixOptions, "prompt"> {
  /** The proposal prompt versions to compare, each run over every matrix entry. */
  readonly prompts: readonly VersionedPrompt[];
  /** The defaults in force, which a pick must not be worse than; the shipped ones by default. */
  readonly current?: readonly TierDefault[];
}

const NO_PROMPTS = aaError("USER_INVALID_ARGUMENT", "Name at least one prompt version to tune");

/** Only ratio metrics are kept: timings and memory change from run to run. */
const RATIO_METRICS = HEADLINE_METRICS.filter((metric) => metric.unit === "ratio");

function cellOf(entry: MatrixEntryResult, prompt: VersionedPrompt): TuningCell {
  const { report } = entry;
  const metrics: Partial<Record<EvalMetric, number | null>> = {};
  for (const metric of RATIO_METRICS) metrics[metric.id] = metric.read(report);
  return {
    label: entry.label,
    tier: entry.tier,
    provider: report.run.provider,
    model: report.run.model,
    serverVersion: report.run.serverVersion,
    prompt: prompt.version,
    metrics,
    unsupportedEffective: report.controls?.unsupportedEffective ?? 0,
  };
}

/**
 * The tuning loop (P5-T6): the model matrix on the synthetic pack once per prompt version, every
 * entry's ratio metrics kept as one cell, then the default picked per hardware tier. The result
 * holds no timestamps or timings, so the same models give the same file. Errors when an entry's
 * every control failed, as that run measured nothing to pick from.
 */
export async function runTuning(options: TuningOptions): Promise<Result<TuningResult>> {
  if (options.prompts.length === 0) return err(NO_PROMPTS);
  const cells: TuningCell[] = [];
  let controls: TuningResult["controls"] = [];
  for (const prompt of options.prompts) {
    const output = await runMatrix({ ...options, prompt });
    if (!output.ok) return output;
    const failed = everyControlFailed(output.value);
    if (failed !== undefined) return err(failed);
    controls = output.value.result.controls;
    for (const entry of output.value.result.entries) cells.push(cellOf(entry, prompt));
  }
  const dryRun = options.dryRun === true;
  const picks = pickDefaults({ dryRun, cells }, options.current ?? TIER_DEFAULTS);
  return ok({ formatVersion: 1, dryRun, controls, cells, picks });
}
