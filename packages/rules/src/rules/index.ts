import type { Rule } from "#src/rule.ts";
import { controlCoverage } from "#src/rules/control-coverage.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";
import { crossReferences } from "#src/rules/cross-references.ts";
import { documentSet } from "#src/rules/document-set.ts";
import { documentsReviewed } from "#src/rules/documents-reviewed.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { interviewPacks } from "#src/rules/interview-packs.ts";
import { justificationWording } from "#src/rules/justification-wording.ts";
import { matrixLint } from "#src/rules/matrix-lint.ts";
import { redactionCheck } from "#src/rules/redaction-check.ts";
import { rfiLog } from "#src/rules/rfi-log.ts";

export { controlCoverage } from "#src/rules/control-coverage.ts";
export { controlMatrix } from "#src/rules/control-matrix.ts";
export { crossReferences } from "#src/rules/cross-references.ts";
export { documentSet } from "#src/rules/document-set.ts";
export { documentsReviewed } from "#src/rules/documents-reviewed.ts";
export { evidenceRegister } from "#src/rules/evidence-register.ts";
export { gapRequests } from "#src/rules/gap-requests.ts";
export { interviewPacks } from "#src/rules/interview-packs.ts";
export { DEFAULT_HOUSE_STYLE, justificationWording } from "#src/rules/justification-wording.ts";
export { lintErrors, matrixLint } from "#src/rules/matrix-lint.ts";
export { redactionCheck } from "#src/rules/redaction-check.ts";
export { numberedRfis, rfiLog } from "#src/rules/rfi-log.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [
  evidenceRegister,
  documentSet,
  controlMatrix,
  controlCoverage,
  crossReferences,
  rfiLog,
  interviewPacks,
  justificationWording,
  matrixLint,
  documentsReviewed,
  redactionCheck,
];
