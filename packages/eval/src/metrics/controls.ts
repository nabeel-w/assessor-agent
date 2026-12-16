import type {
  AssessmentOutcome,
  ControlMetrics,
  ControlRunResult,
  EvalLabels,
  EvalRun,
  IsmId,
  OutcomeDisagreement,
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

const byId = (a: IsmId, b: IsmId) => a.localeCompare(b);

/** Pairs each labelled control in the run's scope with the run's result for it. */
function scoredControls(labels: EvalLabels, run: EvalRun): ScoredControl[] {
  const scope = new Set(run.controlScope ?? labels.controls.map((c) => c.ismId));
  const results = new Map((run.controls ?? []).map((r) => [r.ismId, r]));
  return labels.controls
    .filter((label) => scope.has(label.ismId))
    .map((label) => ({ label, result: results.get(label.ismId) }))
    .sort((a, b) => byId(a.label.ismId, b.label.ismId));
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
  const labelled = new Set(labels.controls.map((c) => c.ismId));
  const proposedEffective = (c: ScoredControl) => c.result?.outcome === "Effective";
  const citations = citationMetrics(controls);
  const guards = guardMetrics(ran);
  return {
    scored: [...scored],
    missing: controls.filter((c) => c.result === undefined).map((c) => c.label.ismId),
    unlabelled: results
      .map((r) => r.ismId)
      .filter((id) => !labelled.has(id))
      .sort(byId),
    outcomeAgreement: ratioOf(controls, agrees),
    falseEffective: ratioOf(
      controls.filter((c) => c.label.outcome !== "Effective"),
      proposedEffective,
    ),
    unsupportedEffective: ran.filter((r) => r.outcome === "Effective" && r.citations.length === 0)
      .length,
    gapRecall: ratioOf(
      controls.filter((c) => isGap(c.label.outcome)),
      (c) => isGap(c.result?.outcome),
    ),
    citationPrecision: citations.precision,
    citationRecall: citations.recall,
    guardFailure: guards.overall,
    guardsByName: guards.byName,
    needsAssessor: ratioOf(controls, (c) => c.result?.status === "needs-assessor"),
    failed: ratioOf(controls, (c) => c.result?.status === "failed"),
    disagreements: disagreements(controls),
    timeMs: distribution(ran.map((r) => r.durationMs)),
    peakRssBytes: distribution(ran.flatMap((r) => r.peakRssBytes ?? [])),
  };
}
