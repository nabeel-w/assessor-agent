import type { Rule } from "#src/rule.ts";
import { controlCoverage } from "#src/rules/control-coverage.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";
import { crossReferences } from "#src/rules/cross-references.ts";
import { documentSet } from "#src/rules/document-set.ts";
import { documentsReviewed } from "#src/rules/documents-reviewed.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { matrixLint } from "#src/rules/matrix-lint.ts";
import { redactionCheck } from "#src/rules/redaction-check.ts";

export { controlCoverage } from "#src/rules/control-coverage.ts";
export { controlMatrix } from "#src/rules/control-matrix.ts";
export { crossReferences } from "#src/rules/cross-references.ts";
export { documentSet } from "#src/rules/document-set.ts";
export { documentsReviewed } from "#src/rules/documents-reviewed.ts";
export { evidenceRegister } from "#src/rules/evidence-register.ts";
export { lintErrors, matrixLint } from "#src/rules/matrix-lint.ts";
export { redactionCheck } from "#src/rules/redaction-check.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [
  evidenceRegister,
  documentSet,
  controlMatrix,
  controlCoverage,
  crossReferences,
  matrixLint,
  documentsReviewed,
  redactionCheck,
];
