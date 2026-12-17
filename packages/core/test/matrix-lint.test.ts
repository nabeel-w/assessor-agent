import { describe, expect, test } from "bun:test";
import { type FirmLintCheck, LintRuleSet, MatrixLintRow } from "#src/index.ts";

const CHECK: FirmLintCheck = {
  id: "cites-document",
  column: "justification",
  pattern: "[A-Z]{2,5}-\\d{3}",
  when: "does-not-match",
  outcomes: ["Effective"],
  severity: "warning",
  message: "The justification cites no document id.",
};

describe("matrix lint rule set (FR-48)", () => {
  test("takes built-in severities and the firm's own checks", () => {
    const set: LintRuleSet = { severities: { "copied-justification": "off" }, checks: [CHECK] };
    expect(LintRuleSet.parse(set)).toEqual(set);
  });

  test("refuses a bad pattern, a built-in's name, a repeated id and an unknown check", () => {
    for (const set of [
      { checks: [{ ...CHECK, pattern: "(" }] },
      { checks: [{ ...CHECK, id: "malformed-id" }] },
      { checks: [CHECK, CHECK] },
      { severities: { "no-such-check": "off" } },
    ]) {
      expect(LintRuleSet.safeParse(set).success).toBe(false);
    }
  });

  test("a lint row names its check, severity and control", () => {
    const row = {
      check: "malformed-id",
      severity: "error",
      path: "annex.xlsx",
      sheet: 1,
      control: "ism-0974",
      ismId: "ISM-0974",
      detail: "x",
    } as const;
    expect(MatrixLintRow.parse(row)).toEqual(row);
  });
});
