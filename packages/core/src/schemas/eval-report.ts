import { z } from "zod";
import { AssessmentOutcome, RuleId } from "#src/schemas/assessment.ts";
import { LabelSignOff } from "#src/schemas/eval-labels.ts";
import { EvalFinding, EvalRunInfo } from "#src/schemas/eval-run.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { GuardName } from "#src/schemas/proposal.ts";
import { Count } from "#src/schemas/records.ts";

/**
 * The metrics harness's report on one run, and its comparison of two (P4-T2; PRD FR-21, FR-22,
 * SR-11). `@aa/eval` writes both as JSON and as Markdown; the JSON is the record a later run is
 * compared against, so its shape is fixed here.
 */

/** `hits` out of `total`, and their ratio (null when nothing was there to count). */
export const EvalRatio = z.strictObject({
  hits: Count,
  total: Count,
  value: z.number().min(0).max(1).nullable(),
});
export type EvalRatio = z.infer<typeof EvalRatio>;

/** A distribution of per-control measurements (nearest-rank percentiles). */
export const EvalDistribution = z.strictObject({
  count: Count,
  mean: z.number().nonnegative(),
  p50: z.number().nonnegative(),
  p95: z.number().nonnegative(),
  max: z.number().nonnegative(),
});
export type EvalDistribution = z.infer<typeof EvalDistribution>;

/** A scored control whose outcome differs from its label (`produced` null: no outcome). */
export const OutcomeDisagreement = z.strictObject({
  ismId: IsmId,
  expected: AssessmentOutcome,
  produced: AssessmentOutcome.nullable(),
});
export type OutcomeDisagreement = z.infer<typeof OutcomeDisagreement>;

/** How often one guard failed among the checks it made. */
export const GuardFailures = z.strictObject({ guard: GuardName, failures: EvalRatio });
export type GuardFailures = z.infer<typeof GuardFailures>;

/**
 * Metrics over the controls the run was asked to assess (`scored`, the labelled controls in its
 * scope; `missing`, those it has no result for; `unlabelled`, results for controls not labelled).
 * - `outcomeAgreement`: controls whose outcome equals the label.
 * - `falseEffective`: of the controls labelled other than Effective, those proposed Effective.
 * - `unsupportedEffective`: Effective proposals that cite nothing (FR-22).
 * - `gapRecall`: of the controls labelled a gap (Ineffective, Not implemented, No visibility),
 *   those the run also gave a gap outcome.
 * - `citationPrecision`: citations that match a labelled evidence quote of their control (same
 *   file, one normalised quote containing the other); `citationRecall`: labelled quotes matched.
 * - `guardFailure`: failed guard checks among all checks; `needsAssessor`: controls left for the
 *   assessor after the retry; `failed`: controls with no proposal at all.
 */
export const ControlMetrics = z.strictObject({
  scored: z.array(IsmId),
  missing: z.array(IsmId),
  unlabelled: z.array(IsmId),
  outcomeAgreement: EvalRatio,
  falseEffective: EvalRatio,
  unsupportedEffective: Count,
  gapRecall: EvalRatio,
  citationPrecision: EvalRatio,
  citationRecall: EvalRatio,
  guardFailure: EvalRatio,
  guardsByName: z.array(GuardFailures),
  needsAssessor: EvalRatio,
  failed: EvalRatio,
  disagreements: z.array(OutcomeDisagreement),
  timeMs: EvalDistribution.nullable(),
  peakRssBytes: EvalDistribution.nullable(),
});
export type ControlMetrics = z.infer<typeof ControlMetrics>;

/** Recall and precision of one rule's findings. */
export const RuleFindingMetrics = z.strictObject({
  ruleId: RuleId,
  recall: EvalRatio,
  precision: EvalRatio,
});
export type RuleFindingMetrics = z.infer<typeof RuleFindingMetrics>;

/** Metrics over the rule findings: the seeded gaps found (recall) and the findings that hold. */
export const FindingMetrics = z.strictObject({
  recall: EvalRatio,
  precision: EvalRatio,
  byRule: z.array(RuleFindingMetrics),
  missed: z.array(EvalFinding),
  unexpected: z.array(EvalFinding),
});
export type FindingMetrics = z.infer<typeof FindingMetrics>;

/** The labels a report was scored against; unsigned labels never gate a release. */
export const EvalLabelsInfo = z.strictObject({
  organisation: z.string().min(1),
  signOff: LabelSignOff,
  controls: Count,
  findings: Count,
});
export type EvalLabelsInfo = z.infer<typeof EvalLabelsInfo>;

/** The report on one run; a section is null when the run did not produce it. */
export const EvalReport = z.strictObject({
  formatVersion: z.literal(1),
  run: EvalRunInfo,
  labels: EvalLabelsInfo,
  controls: ControlMetrics.nullable(),
  findings: FindingMetrics.nullable(),
});
export type EvalReport = z.infer<typeof EvalReport>;

/** The headline metrics two reports are compared on. */
export const EvalMetric = z.enum([
  "outcome-agreement",
  "false-effective",
  "citation-precision",
  "citation-recall",
  "control-gap-recall",
  "finding-recall",
  "finding-precision",
  "guard-failure",
  "needs-assessor",
  "time-p50-ms",
  "time-p95-ms",
  "peak-rss-max-bytes",
]);
export type EvalMetric = z.infer<typeof EvalMetric>;

/** `better` and `worse` follow the metric's direction; `n/a` when either run lacks it. */
export const MetricVerdict = z.enum(["better", "worse", "same", "n/a"]);
export type MetricVerdict = z.infer<typeof MetricVerdict>;

export const MetricDelta = z.strictObject({
  metric: EvalMetric,
  base: z.number().nullable(),
  head: z.number().nullable(),
  delta: z.number().nullable(),
  verdict: MetricVerdict,
});
export type MetricDelta = z.infer<typeof MetricDelta>;

/**
 * `head` compared with `base`. `fixed` and `broken` list the controls whose outcome came to
 * agree, or stopped agreeing, with the label. `releaseBlocked` is true when head is worse on a
 * metric that gates a release (false Effective rate or citation precision, BUILD-SPEC Testing).
 */
export const EvalComparison = z.strictObject({
  formatVersion: z.literal(1),
  base: EvalRunInfo,
  head: EvalRunInfo,
  metrics: z.array(MetricDelta),
  fixed: z.array(IsmId),
  broken: z.array(IsmId),
  releaseBlocked: z.boolean(),
});
export type EvalComparison = z.infer<typeof EvalComparison>;
