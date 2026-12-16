import type { Rule } from "#src/rule.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";

export { evidenceRegister } from "#src/rules/evidence-register.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [evidenceRegister];
