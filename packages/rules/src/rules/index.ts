import type { Rule } from "#src/rule.ts";
import { controlCoverage } from "#src/rules/control-coverage.ts";
import { documentSet } from "#src/rules/document-set.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";

export { controlCoverage } from "#src/rules/control-coverage.ts";
export { documentSet } from "#src/rules/document-set.ts";
export { evidenceRegister } from "#src/rules/evidence-register.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [evidenceRegister, documentSet, controlCoverage];
