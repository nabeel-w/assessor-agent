import type {
  ComparisonMismatch,
  ControlMetrics,
  EvalComparison,
  EvalReport,
  IsmId,
  MetricDelta,
  MetricVerdict,
} from "@aa/core";
import { HEADLINE_METRICS, type HeadlineMetric } from "#src/headline.ts";
import { round6 } from "#src/metrics/stats.ts";

function delta(metric: HeadlineMetric, base: EvalReport, head: EvalReport): MetricDelta {
  const before = metric.read(base);
  const after = metric.read(head);
  if (before === null || after === null) {
    return { metric: metric.id, base: before, head: after, delta: null, verdict: "n/a" };
  }
  const change = round6(after - before);
  const verdict: MetricVerdict =
    change === 0 ? "same" : change > 0 === metric.higherIsBetter ? "better" : "worse";
  return { metric: metric.id, base: before, head: after, delta: change, verdict };
}

const wrongIn = (metrics: ControlMetrics) => new Set(metrics.disagreements.map((d) => d.ismId));

/** Controls scored by both runs that were wrong in `from` and right in `to`. */
function corrected(from: ControlMetrics, to: ControlMetrics): IsmId[] {
  const wrongBefore = wrongIn(from);
  const wrongAfter = wrongIn(to);
  return to.scored.filter((id) => wrongBefore.has(id) && !wrongAfter.has(id));
}

/** Why the two reports measured different things (#130): other labels, another scope. */
function mismatches(base: EvalReport, head: EvalReport): ComparisonMismatch[] {
  const { labels: a } = base;
  const { labels: b } = head;
  const labels = a.organisation !== b.organisation || a.controls !== b.controls;
  const scopeOf = (report: EvalReport) => (report.controls?.scored ?? []).join(",");
  const scope = base.controls !== null && head.controls !== null && scopeOf(base) !== scopeOf(head);
  return [
    ...(labels || a.findings !== b.findings ? ["labels" as const] : []),
    ...(scope ? ["scope" as const] : []),
  ];
}

/**
 * Compares `head` with `base` on every headline metric, and lists the controls whose outcome
 * came right (`fixed`) or went wrong (`broken`) between them. A gating metric head does not
 * measure blocks the release as surely as a worse one (#130); the verdict binds only for
 * signed-off labels and like-for-like runs (`gateApplies`).
 */
export function compareReports(base: EvalReport, head: EvalReport): EvalComparison {
  const metrics = HEADLINE_METRICS.map((metric) => delta(metric, base, head));
  const gating = HEADLINE_METRICS.filter((m) => m.gatesRelease);
  const notMeasured = gating.filter((m) => m.read(head) === null).map((m) => m.id);
  const gatingIds = new Set(gating.map((m) => m.id));
  const worse = metrics.some((m) => gatingIds.has(m.metric) && m.verdict === "worse");
  const mismatch = mismatches(base, head);
  const signed = [base, head].every((report) => report.labels.signOff.status === "signed");
  const before = base.controls;
  const after = head.controls;
  return {
    formatVersion: 1,
    base: base.run,
    head: head.run,
    metrics,
    fixed: before && after ? corrected(before, after) : [],
    broken: before && after ? corrected(after, before) : [],
    notMeasured,
    mismatch,
    releaseBlocked: worse || notMeasured.length > 0,
    gateApplies: signed && mismatch.length === 0,
  };
}
