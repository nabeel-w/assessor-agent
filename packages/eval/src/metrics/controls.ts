import {
  type AssessmentOutcome,
  byCodeUnit,
  type ControlMetrics,
  type ControlRunResult,
  type EvalLabels,
  type EvalRun,
  type OutcomeDisagreement,
} from "@aa/core";
import { citationMetrics, type ScoredControl } from "#src/metrics/citations.ts";
import { guardMetrics } from "#src/metrics/guards.ts";
import { distribution, ratioOf } from "#src/metrics/stats.ts";

/** Outcomes that say the control is not met: what an assessor reports as a gap. */
const GAP_OUTCOMES: ReadonlySet<AssessmentOutcome> = new Set([
  "Ineffective",
  "Not implemented",
  "No visibility",
]);

const isGap = (outcome: AssessmentOutcome | undefined) =>
  outcome !== undefined && GAP_OUTCOMES.has(outcome);

/** The labels the PRD's false "Effective" target is measured on (#130). */
const PRD_NOT_EFFECTIVE: ReadonlySet<AssessmentOutcome> = new Set([
  "No visibility",
  "Not implemented",
]);

/**
 * Ids the run named that the labels do not: results for unlabelled controls, and controls in its
 * scope that are not labelled (#130). Both are ignored by every metric, so both are listed.
 */
function unlabelledIds(labels: EvalLabels, run: EvalRun, results: readonly ControlRunResult[]) {
  const labelled = new Set(labels.controls.map((c) => c.ismId));
  const named = [...results.map((r) => r.ismId), ...(run.controlScope ?? [])];
  return [...new Set(named.filter((id) => !labelled.has(id)))].sort(byCodeUnit);
}

/** Pairs each labelled control in the run's scope with the run's result for it. */
function scoredControls(labels: EvalLabels, run: EvalRun): ScoredControl[] {
  const scope = new Set(run.controlScope ?? labels.controls.map((c) => c.ismId));
  const results = new Map((run.controls ?? []).map((r) => [r.ismId, r]));
  return labels.controls
    .filter((label) => scope.has(label.ismId))
    .map((label) => ({ label, result: results.get(label.ismId) }))
    .sort((a, b) => byCodeUnit(a.label.ismId, b.label.ismId));
}

const agrees = ({ label, result }: ScoredControl) => result?.outcome === label.outcome;

function disagreements(controls: readonly ScoredControl[]): OutcomeDisagreement[] {
  return controls
    .filter((c) => !agrees(c))
    .map(({ label, result }) => ({
      ismId: label.ismId,
      expected: label.outcome,
      produced: result?.outcome ?? null,
    }));
}

/** The control metrics of a run that proposed outcomes (see `ControlMetrics` for each one). */
export function controlMetrics(
  labels: EvalLabels,
  run: EvalRun,
  results: readonly ControlRunResult[],
): ControlMetrics {
  const controls = scoredControls(labels, run);
  const scored = new Set(controls.map((c) => c.label.ismId));
  const ran = results.filter((r) => scored.has(r.ismId));
  const proposedEffective = (c: ScoredControl) => c.result?.outcome === "Effective";
  const citations = citationMetrics(controls);
  const guards = guardMetrics(ran);
  return {
    scored: [...scored],
    missing: controls.filter((c) => c.result === undefined).map((c) => c.label.ismId),
    unlabelled: unlabelledIds(labels, run, results),
    outcomeAgreement: ratioOf(controls, agrees),
    falseEffective: ratioOf(
      controls.filter((c) => c.label.outcome !== "Effective"),
      proposedEffective,
    ),
    prdFalseEffective: ratioOf(
      controls,
      (c) => PRD_NOT_EFFECTIVE.has(c.label.outcome) && proposedEffective(c),
    ),
    unsupportedEffective: ran.filter((r) => r.outcome === "Effective" && r.citations.length === 0)
      .length,
    gapRecall: ratioOf(
      controls.filter((c) => isGap(c.label.outcome)),
      (c) => isGap(c.result?.outcome),
    ),
    citationPrecision: citations.precision,
    citationRecall: citations.recall,
    unresolvedCitations: citations.unresolved,
    guardFailure: guards.overall,
    guardsByName: guards.byName,
    needsAssessor: ratioOf(controls, (c) => c.result?.status === "needs-assessor"),
    failed: ratioOf(controls, (c) => c.result?.status === "failed"),
    disagreements: disagreements(controls),
    timeMs: distribution(ran.map((r) => r.durationMs)),
    peakRssBytes: distribution(ran.flatMap((r) => r.peakRssBytes ?? [])),
  };
}
