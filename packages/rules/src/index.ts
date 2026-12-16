/**
 * @aa/rules: deterministic checks FR-40 to FR-50. Every rule is a `defineRule` in `src/rules/`,
 * listed in `RULES`; `runTask` runs them before any model step and records which engine made
 * each output (FR-50); `toMarkdown` and `toXlsx` are the views. See README.md.
 */
export { ownLines, type RuleDocument, type RuleInput } from "#src/input.ts";
export { loadRuleInput } from "#src/load.ts";
export { ismIdOf, type MatrixRow, matrixRows } from "#src/matrix.ts";
export { type DocumentMetadata, documentMetadata, FRONT_LINES } from "#src/metadata.ts";
export {
  type Cell,
  type Column,
  defineRule,
  type Evaluation,
  type FindingDraft,
  type Rule,
  type RuleOutput,
  type RuleSpec,
  type Table,
  tableOf,
} from "#src/rule.ts";
export {
  documentsReviewed,
  evidenceRegister,
  lintErrors,
  matrixLint,
  RULES,
  redactionCheck,
} from "#src/rules/index.ts";
export {
  type ModelStep,
  runRules,
  runTask,
  type TaskOptions,
  type TaskRun,
} from "#src/run.ts";
export { findSensitive, type Sensitive } from "#src/sensitive.ts";
export { type SheetRow, sheetRows } from "#src/sheet.ts";
export { markdownCell, toMarkdown } from "#src/views/markdown.ts";
export { engineText, findingsTable } from "#src/views/tables.ts";
export { toXlsx } from "#src/views/xlsx.ts";
