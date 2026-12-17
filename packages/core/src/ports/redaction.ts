import type { SensitiveKind } from "#src/schemas/export-checks.ts";

/**
 * The redaction check (FR-49, PRD task 14; SR-10) as a port: what it finds in one text, a line at
 * a time. `@aa/rules` implements it (`findSensitive`) and `apps/cli` injects it, so `@aa/export`
 * can screen the text it is about to write without importing the rules.
 */
export interface SensitiveFind {
  readonly kind: SensitiveKind;
  /** What it looks like, such as `password` or `mobile number`; never the text itself. */
  readonly what: string;
}

/** Everything sensitive in `text`, in order. */
export type RedactionScreen = (text: string) => readonly SensitiveFind[];
