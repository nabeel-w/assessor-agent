import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { AssessmentOutcome, EvidenceQuality, RuleId } from "#src/schemas/assessment.ts";
import { PackPath, RuleFindingKind } from "#src/schemas/eval-labels.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { GuardName } from "#src/schemas/proposal.ts";
import { Count, IsoInstant } from "#src/schemas/records.ts";

/**
 * What one evaluation run produced on the synthetic pack (P4-T2): the input of the metrics
 * harness in `@aa/eval`. A runner (the model matrix of P4-T3, the smoke subset of P4-T4, or a
 * rules-only run) writes one `EvalRun` as JSON; the harness scores it against the labels. Every
 * citation names a pack file by its path, so a runner maps its span ids back to pack paths.
 */

/** One guard's verdict on one attempt at a proposal; a failed first attempt is retried once. */
export const GuardCheck = z.strictObject({
  guard: GuardName,
  attempt: z.int().min(1).max(2),
  passed: z.boolean(),
});
export type GuardCheck = z.infer<typeof GuardCheck>;

/** A quote a proposal cites, by the pack file it says the quote is in. */
export const EvalCitation = z.strictObject({
  path: PackPath,
  quote: z.string().min(1).max(4000),
});
export type EvalCitation = z.infer<typeof EvalCitation>;

/**
 * How the loop ended for one control: a recorded proposal, a proposal that still failed its
 * guards after the retry (marked for the assessor), or no proposal at all (a model or run error).
 */
export const ControlRunStatus = z.enum(["proposed", "needs-assessor", "failed"]);
export type ControlRunStatus = z.infer<typeof ControlRunStatus>;

/**
 * The run's result for one control. `outcome` is the last proposal's, absent only when the
 * control `failed`. `durationMs` is the wall time spent on the control; `peakRssBytes` the
 * process's peak resident memory while it ran, where the runner measured it.
 */
export const ControlRunResult = z
  .strictObject({
    ismId: IsmId,
    status: ControlRunStatus,
    outcome: AssessmentOutcome.optional(),
    quality: EvidenceQuality.optional(),
    citations: z.array(EvalCitation),
    guards: z.array(GuardCheck),
    durationMs: z.number().nonnegative(),
    peakRssBytes: Count.optional(),
  })
  .refine(
    (c) => (c.outcome === undefined) === (c.status === "failed"),
    "a control has an outcome unless it failed",
  );
export type ControlRunResult = z.infer<typeof ControlRunResult>;

/** A finding a rule made, identified as the labels identify it: rule, kind and subject. */
export const EvalFinding = z.strictObject({
  ruleId: RuleId,
  kind: RuleFindingKind,
  subject: z.string().min(1).max(100),
});
export type EvalFinding = z.infer<typeof EvalFinding>;

/**
 * What made the run: the model and the provider id that served it (both null for a rules-only
 * run; Amendment A1, so a hosted model's results are told apart from a local one's), the version
 * its server reported (null when it reported none) and the version of every prompt used, by
 * prompt name.
 */
export const EvalRunInfo = z
  .strictObject({
    label: z.string().min(1).max(100),
    provider: ModelProvider.nullable(),
    model: z.string().min(1).max(200).nullable(),
    serverVersion: z.string().min(1).max(200).nullable(),
    promptVersions: z.record(z.string().min(1).max(100), z.string().min(1).max(50)),
    startedAt: IsoInstant,
  })
  .refine(
    (info) => (info.provider === null) === (info.model === null),
    "a run names its provider exactly when it names a model",
  );
export type EvalRunInfo = z.infer<typeof EvalRunInfo>;

/**
 * One run. A section the run did not produce is absent and its metrics are not measured:
 * a rules-only run has no `controls`, a proposal-only run no `findings`. `controlScope` lists
 * the labelled controls the run was asked to assess (a smoke subset); absent means all of them.
 */
export const EvalRun = z
  .strictObject({
    formatVersion: z.literal(1),
    run: EvalRunInfo,
    controlScope: z.array(IsmId).min(1).optional(),
    controls: z.array(ControlRunResult).optional(),
    findings: z.array(EvalFinding).optional(),
  })
  .superRefine((run, ctx) => {
    const ids = (run.controls ?? []).map((c) => c.ismId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "each control has one result" });
    }
  });
export type EvalRun = z.infer<typeof EvalRun>;
