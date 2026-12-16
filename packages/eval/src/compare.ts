import type {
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

/**
 * Compares `head` with `base` on every headline metric, and lists the controls whose outcome
 * came right (`fixed`) or went wrong (`broken`) between them.
 */
export function compareReports(base: EvalReport, head: EvalReport): EvalComparison {
  const metrics = HEADLINE_METRICS.map((metric) => delta(metric, base, head));
  const gating = new Set(HEADLINE_METRICS.filter((m) => m.gatesRelease).map((m) => m.id));
  const before = base.controls;
  const after = head.controls;
  return {
    formatVersion: 1,
    base: base.run,
    head: head.run,
    metrics,
    fixed: before && after ? corrected(before, after) : [],
    broken: before && after ? corrected(after, before) : [],
    releaseBlocked: metrics.some((m) => gating.has(m.metric) && m.verdict === "worse"),
  };
}
