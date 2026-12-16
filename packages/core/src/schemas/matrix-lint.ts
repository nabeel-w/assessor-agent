import { z } from "zod";
import { AssessmentOutcome } from "#src/schemas/assessment.ts";
import { RULE_FINDING_KINDS } from "#src/schemas/eval-labels.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { FindingKind } from "#src/schemas/rules.ts";

/**
 * Matrix lint (PRD FR-48, task 12): the checks a controls matrix passes before QA, and the rule
 * set a firm adds to them. A firm's rule set is data, not code: it can change a built-in check's
 * severity or switch it off, and add its own checks, each a pattern on one column of the matrix.
 * An `error` blocks `aa seal`; a `warning` is reported only.
 */

/** The built-in checks, named as the pack's FR-48 finding kinds. */
export const BUILT_IN_LINT_CHECKS = RULE_FINDING_KINDS["FR-48"];
export const BuiltInLintCheck = z.enum(BUILT_IN_LINT_CHECKS);
export type BuiltInLintCheck = z.infer<typeof BuiltInLintCheck>;

export const LintSeverity = z.enum(["error", "warning"]);
export type LintSeverity = z.infer<typeof LintSeverity>;

/** The columns of a controls matrix that lint reads, whatever the sheet calls them. */
export const MatrixColumn = z.enum([
  "control",
  "topic",
  "outcome",
  "statement",
  "evidence",
  "quality",
  "justification",
]);
export type MatrixColumn = z.infer<typeof MatrixColumn>;

/** A pattern a firm's check tests: a regular expression, matched without regard to case. */
const LintPattern = z
  .string()
  .min(1)
  .max(200)
  .refine((pattern) => {
    try {
      new RegExp(pattern, "iu");
      return true;
    } catch {
      return false;
    }
  }, "must be a valid regular expression");

/**
 * One check of the firm's own: rows (of the given outcomes, or all) whose `column` `matches` or
 * `does-not-match` the pattern are reported with `message`. An empty cell never matches.
 */
export const FirmLintCheck = z.strictObject({
  id: FindingKind.max(60).refine(
    (id) => !(BUILT_IN_LINT_CHECKS as readonly string[]).includes(id),
    "must not reuse a built-in check's name",
  ),
  column: MatrixColumn,
  pattern: LintPattern,
  when: z.enum(["matches", "does-not-match"]),
  outcomes: z.array(AssessmentOutcome).min(1).optional(),
  severity: LintSeverity,
  message: z.string().min(1).max(300),
});
export type FirmLintCheck = z.infer<typeof FirmLintCheck>;

/** A firm's rule set: built-in severities to change (or `off`), and its own checks. */
export const LintRuleSet = z.strictObject({
  severities: z.partialRecord(BuiltInLintCheck, z.enum(["error", "warning", "off"])).optional(),
  checks: z
    .array(FirmLintCheck)
    .max(100)
    .refine((checks) => new Set(checks.map((c) => c.id)).size === checks.length, "ids are unique")
    .optional(),
});
export type LintRuleSet = z.infer<typeof LintRuleSet>;

/**
 * One problem lint found in a matrix row: which check, how severe, where (file and sheet), the
 * control as the row writes it and as an ISM id where it reads as one.
 */
export const MatrixLintRow = z.strictObject({
  check: FindingKind,
  severity: LintSeverity,
  path: z.string().min(1),
  sheet: z.int().positive().optional(),
  control: z.string().min(1),
  ismId: IsmId.optional(),
  detail: z.string().min(1).max(300),
});
export type MatrixLintRow = z.infer<typeof MatrixLintRow>;
