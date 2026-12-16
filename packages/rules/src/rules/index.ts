import type { Rule } from "#src/rule.ts";
import { documentsReviewed } from "#src/rules/documents-reviewed.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { matrixLint } from "#src/rules/matrix-lint.ts";
import { redactionCheck } from "#src/rules/redaction-check.ts";

export { documentsReviewed } from "#src/rules/documents-reviewed.ts";
export { evidenceRegister } from "#src/rules/evidence-register.ts";
export { lintErrors, matrixLint } from "#src/rules/matrix-lint.ts";
export { redactionCheck } from "#src/rules/redaction-check.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [
  evidenceRegister,
  matrixLint,
  documentsReviewed,
  redactionCheck,
];
