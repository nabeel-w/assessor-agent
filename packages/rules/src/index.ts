/**
 * @aa/rules: deterministic checks FR-40 to FR-50. Every rule is a `defineRule` in `src/rules/`,
 * listed in `RULES`; `runTask` runs them before any model step and records which engine made
 * each output (FR-50); `toMarkdown` and `toXlsx` are the views. See README.md.
 */

export { normaliseIsmId, proposeColumnMapping } from "#src/control-columns.ts";
export { ownLines, type RuleDocument, type RuleInput } from "#src/input.ts";
export { loadRuleInput } from "#src/load.ts";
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
export { controlMatrix } from "#src/rules/control-matrix.ts";
export { crossReferences } from "#src/rules/cross-references.ts";
export { evidenceRegister, RULES } from "#src/rules/index.ts";
export {
  type ModelStep,
  runRules,
  runTask,
  type TaskOptions,
  type TaskRun,
} from "#src/run.ts";
export { markdownCell, toMarkdown } from "#src/views/markdown.ts";
export { engineText, findingsTable } from "#src/views/tables.ts";
export { toXlsx } from "#src/views/xlsx.ts";
