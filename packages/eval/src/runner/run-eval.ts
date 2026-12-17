import {
  type AaError,
  aaError,
  type ControlRunResult,
  type EvalFinding,
  EvalRun,
  type EvalRunInfo,
  err,
  errorJson,
  type GuardCheck,
  type IsmId,
  ok,
  type Result,
} from "@aa/core";

/**
 * The runner seam of the evaluation suite (P4-T4). It is kept minimal so that the model matrix
 * (P4-T3) can reuse it or replace it: a runner says how one control is assessed and how the rule
 * findings are made; `runEval` drives them over the controls, measures each control's time and
 * memory, and returns the `EvalRun` that `scoreRun` scores. It knows nothing of models: the
 * smoke subset plugs in a stub model, the matrix a configured endpoint, and later the agent loop.
 */

/** What assessing one control yields; `runEval` adds the time and memory it measured. */
export type ControlAssessment = Omit<ControlRunResult, "durationMs" | "peakRssBytes">;

/** Assesses one control. A throw is recorded as a failed control, so one bad control never loses the run. */
export type AssessControl = (ismId: IsmId) => Promise<ControlAssessment>;

/** The controls a run assesses, in order, and how. */
export interface ControlPlan {
  readonly ids: readonly IsmId[];
  readonly assess: AssessControl;
}

export interface EvalRunPlan {
  readonly info: EvalRunInfo;
  /** Absent for a rules-only run: the run then has no `controls` section. */
  readonly controls?: ControlPlan;
  /** The labelled controls the run was asked to assess, when a subset (the smoke run's). */
  readonly controlScope?: readonly IsmId[];
  /** The rule findings; absent for a proposal-only run. */
  readonly findings?: () => Promise<Result<readonly EvalFinding[]>>;
}

export interface RunMeasures {
  /** Milliseconds from an arbitrary origin; `performance.now` by default. */
  readonly now: () => number;
  /** The process's peak resident memory so far, in bytes. */
  readonly peakRssBytes: () => number;
}

/** `maxRSS` is in kilobytes. */
const KIB = 1024;

const DEFAULT_MEASURES: RunMeasures = {
  now: () => performance.now(),
  peakRssBytes: () => process.resourceUsage().maxRSS * KIB,
};

/** A failed control's result: no outcome, and why it failed. */
export const failedControl = (
  ismId: IsmId,
  why: AaError,
  guards: readonly GuardCheck[] = [],
): ControlAssessment => ({
  ismId,
  status: "failed",
  citations: [],
  guards: [...guards],
  failure: errorJson(why),
});

const THREW = aaError("INTERNAL_UNEXPECTED", "Assessing the control threw an error");

async function measured(
  ismId: IsmId,
  assess: AssessControl,
  measures: RunMeasures,
): Promise<ControlRunResult> {
  const start = measures.now();
  let assessment: ControlAssessment;
  try {
    assessment = await assess(ismId);
  } catch {
    assessment = failedControl(ismId, THREW);
  }
  return {
    ...assessment,
    durationMs: Math.max(0, measures.now() - start),
    peakRssBytes: measures.peakRssBytes(),
  };
}

/**
 * Runs `plan` one control at a time (BUILD-SPEC: one model request at a time by default), then
 * its findings, and checks the result against `EvalRun`. Errors when the findings fail or the
 * runner produced a run that is not valid (such as two results for one control).
 */
export async function runEval(
  plan: EvalRunPlan,
  measures: RunMeasures = DEFAULT_MEASURES,
): Promise<Result<EvalRun>> {
  const controls: ControlRunResult[] = [];
  if (plan.controls !== undefined) {
    for (const ismId of plan.controls.ids) {
      controls.push(await measured(ismId, plan.controls.assess, measures));
    }
  }
  const findings = plan.findings === undefined ? undefined : await plan.findings();
  if (findings !== undefined && !findings.ok) return findings;
  const parsed = EvalRun.safeParse({
    formatVersion: 1,
    run: plan.info,
    ...(plan.controlScope === undefined ? {} : { controlScope: plan.controlScope }),
    ...(plan.controls === undefined ? {} : { controls }),
    ...(findings === undefined ? {} : { findings: findings.value }),
  });
  return parsed.success
    ? ok(parsed.data)
    : err(
        aaError("INTERNAL_UNEXPECTED", "The evaluation runner made an invalid run", parsed.error),
      );
}
