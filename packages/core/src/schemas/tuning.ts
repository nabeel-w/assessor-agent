import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { HardwareTier, MatrixLabel } from "#src/schemas/eval-matrix.ts";
import { EvalMetric } from "#src/schemas/eval-report.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { ModelName } from "#src/schemas/model-provider.ts";
import { Count } from "#src/schemas/records.ts";

/**
 * The tuning loop of P5-T6: the model matrix run once per prompt version on the synthetic pack,
 * and the default picked per hardware tier from what it recorded (BUILD-SPEC, Model runtime: "the
 * evaluation suite picks the recommended model per tier before each release").
 */

/**
 * One tier's recommended setup. `rules-only` means no model proposes outcomes (`aa map` and
 * `aa gaps --rules-only`). `provisional` defaults come from the BUILD-SPEC starting list, not from
 * a recorded run; `recorded` ones carry the gating metrics they were picked on, which the next
 * pick must not be worse than (BUILD-SPEC, Testing, evaluation and release).
 */
export const TierDefault = z.strictObject({
  tier: HardwareTier,
  mode: z.enum(["model", "rules-only"]),
  model: ModelName.nullable(),
  prompt: PromptVersion,
  status: z.enum(["provisional", "recorded"]),
  basis: z.string().min(1).max(300),
  recorded: z
    .strictObject({
      falseEffective: z.number().min(0).max(1),
      citationPrecision: z.number().min(0).max(1),
    })
    .nullable(),
});
export type TierDefault = z.infer<typeof TierDefault>;

/** One model on one prompt version, and the deterministic metrics its run recorded. */
export const TuningCell = z.strictObject({
  label: MatrixLabel,
  tier: HardwareTier,
  provider: ModelProvider.nullable(),
  model: z.string().min(1).max(200).nullable(),
  serverVersion: z.string().min(1).max(200).nullable(),
  prompt: PromptVersion,
  /** The ratio metrics only: timings and memory differ from run to run. */
  metrics: z.partialRecord(EvalMetric, z.number().min(0).max(1).nullable()),
  unsupportedEffective: Count,
});
export type TuningCell = z.infer<typeof TuningCell>;

/** Why a cell cannot be a tier's default. */
export const TuningReason = z.enum([
  "false-effective-not-measured",
  "false-effective-over-target",
  "gap-recall-under-target",
  "nothing-cited",
  "unsupported-effective",
  "worse-than-release-false-effective",
  "worse-than-release-citation-precision",
]);
export type TuningReason = z.infer<typeof TuningReason>;

/** Each tier's pick: the default it leads to and every candidate it weighed, with its reasons. */
export const TuningPick = z.strictObject({
  tier: HardwareTier,
  default: TierDefault,
  considered: z.array(
    z.strictObject({
      label: MatrixLabel,
      prompt: PromptVersion,
      reasons: z.array(TuningReason),
    }),
  ),
});
export type TuningPick = z.infer<typeof TuningPick>;

/** The committed results file: the controls, every cell in run order and every tier's pick. */
export const TuningResult = z.strictObject({
  formatVersion: z.literal(1),
  /** True when an offline stand-in answered: nothing was learnt about any model. */
  dryRun: z.boolean(),
  controls: z.array(IsmId).min(1),
  cells: z.array(TuningCell).min(1),
  picks: z.array(TuningPick),
});
export type TuningResult = z.infer<typeof TuningResult>;
