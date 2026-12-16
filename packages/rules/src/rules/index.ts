import type { Rule } from "#src/rule.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { interviewPacks } from "#src/rules/interview-packs.ts";
import { justificationWording } from "#src/rules/justification-wording.ts";
import { rfiLog } from "#src/rules/rfi-log.ts";

export { evidenceRegister } from "#src/rules/evidence-register.ts";
export { interviewPacks } from "#src/rules/interview-packs.ts";
export { DEFAULT_HOUSE_STYLE, justificationWording } from "#src/rules/justification-wording.ts";
export { rfiLog } from "#src/rules/rfi-log.ts";

/** Every deterministic rule, in the order a task runs them (by requirement id). */
export const RULES: readonly Rule[] = [
  evidenceRegister,
  rfiLog,
  interviewPacks,
  justificationWording,
];
