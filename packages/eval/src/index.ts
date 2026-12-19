/** @aa/eval: synthetic evidence pack, labels, metrics, model comparison. */
export const PACKAGE = "@aa/eval";

export { compareReports } from "#src/compare.ts";
export { HEADLINE_METRICS, type HeadlineMetric, type MetricUnit } from "#src/headline.ts";
export { LABEL_FILES, labelFileTexts, readLabels } from "#src/labels.ts";
export { comparisonMarkdown } from "#src/markdown/comparison.ts";
export { matrixMarkdown } from "#src/markdown/matrix.ts";
export { reportMarkdown } from "#src/markdown/report.ts";
export { tuningMarkdown } from "#src/markdown/tuning.ts";
export {
  CONTROL_SUBSET,
  type ControlChoice,
  type MatrixOptions,
  type MatrixOutput,
  runMatrix,
} from "#src/matrix/run.ts";
export {
  type AnswerMetrics,
  type AnswerResult,
  answerCitations,
  answerMetrics,
  type LabelledQuestion,
  type ScoredAnswer,
} from "#src/metrics/answers.ts";
export { citationMatches } from "#src/metrics/citations.ts";
export { checkSyntheticPack, PACK_DIR } from "#src/pack.ts";
export { type ProposalStep, proposeControl } from "#src/runner/propose.ts";
export {
  type AssessControl,
  type ControlAssessment,
  type ControlPlan,
  type EvalRunPlan,
  type RunMeasures,
  runEval,
} from "#src/runner/run-eval.ts";
export { parseRun, readRun, scoreRun } from "#src/score.ts";
export { SMOKE_CONTROLS, smokeScope } from "#src/smoke.ts";
export { pickDefaults, reasonsAgainst } from "#src/tuning/pick.ts";
export { runTuning, type TuningOptions } from "#src/tuning/run.ts";
