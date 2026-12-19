import { EvalMetric, type EvalRatio, type EvalReport } from "@aa/core";

/** How a metric's value is shown. */
export type MetricUnit = "ratio" | "ms" | "bytes";

/** One headline metric: how to read it from a report, which way is better, whether it gates. */
export interface HeadlineMetric {
  readonly id: EvalMetric;
  readonly title: string;
  readonly unit: MetricUnit;
  readonly higherIsBetter: boolean;
  /** A release is blocked when this gets worse (BUILD-SPEC, Testing, evaluation and release). */
  readonly gatesRelease: boolean;
  readonly read: (report: EvalReport) => number | null;
  /** For a ratio, the counts behind it. */
  readonly ratio?: (report: EvalReport) => EvalRatio | undefined;
}

type Spec = Omit<HeadlineMetric, "id">;

const ratioMetric = (
  title: string,
  higherIsBetter: boolean,
  pick: (report: EvalReport) => EvalRatio | undefined,
  gatesRelease = false,
): Spec => ({
  title,
  unit: "ratio",
  higherIsBetter,
  gatesRelease,
  read: (report) => pick(report)?.value ?? null,
  ratio: pick,
});

const SPECS: Record<EvalMetric, Spec> = {
  "outcome-agreement": ratioMetric("Outcome agreement", true, (r) => r.controls?.outcomeAgreement),
  "false-effective": ratioMetric(
    'False "Effective" rate',
    false,
    (r) => r.controls?.falseEffective,
    true,
  ),
  "prd-false-effective": ratioMetric(
    'False "Effective" rate (PRD target)',
    false,
    (r) => r.controls?.prdFalseEffective,
  ),
  "citation-precision": ratioMetric(
    "Citation precision",
    true,
    (r) => r.controls?.citationPrecision,
    true,
  ),
  "citation-recall": ratioMetric("Citation recall", true, (r) => r.controls?.citationRecall),
  "control-gap-recall": ratioMetric("Gap recall (controls)", true, (r) => r.controls?.gapRecall),
  "finding-recall": ratioMetric("Gap recall (rule findings)", true, (r) => r.findings?.recall),
  "finding-precision": ratioMetric("Rule finding precision", true, (r) => r.findings?.precision),
  "guard-failure": ratioMetric("Guard failure rate", false, (r) => r.controls?.guardFailure),
  "needs-assessor": ratioMetric("Left for the assessor", false, (r) => r.controls?.needsAssessor),
  "time-p50-ms": {
    title: "Time per control, median",
    unit: "ms",
    higherIsBetter: false,
    gatesRelease: false,
    read: (r) => r.controls?.timeMs?.p50 ?? null,
  },
  "time-p95-ms": {
    title: "Time per control, 95th percentile",
    unit: "ms",
    higherIsBetter: false,
    gatesRelease: false,
    read: (r) => r.controls?.timeMs?.p95 ?? null,
  },
  "peak-rss-max-bytes": {
    title: "Peak memory of the run",
    unit: "bytes",
    higherIsBetter: false,
    gatesRelease: false,
    read: (r) => r.controls?.peakRssBytes?.max ?? null,
  },
};

/** The headline metrics, in the order reports and comparisons list them. */
export const HEADLINE_METRICS: readonly HeadlineMetric[] = EvalMetric.options.map((id) => ({
  id,
  ...SPECS[id],
}));
