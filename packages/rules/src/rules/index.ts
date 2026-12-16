import type { Rule } from "#src/rule.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";
import { crossReferences } from "#src/rules/cross-references.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";

export { controlMatrix } from "#src/rules/control-matrix.ts";
export { crossReferences } from "#src/rules/cross-references.ts";
export { evidenceRegister } from "#src/rules/evidence-register.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [evidenceRegister, controlMatrix, crossReferences];
