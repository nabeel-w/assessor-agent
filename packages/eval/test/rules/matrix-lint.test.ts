import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { LintRuleSet, MatrixLintRow } from "@aa/core";
import { lintErrors, matrixLint, type RuleOutput } from "@aa/rules";
import { comparable, ingestPack, type PackRun, packPath, sortedJson } from "./pack-engagement.ts";

/**
 * FR-48 golden test: matrix lint over the ingested synthetic pack finds exactly the labelled
 * problems in the client's controls annex, each with its severity, and its errors would block
 * `aa seal`. A firm's rule set changes what it reports.
 */

let pack: PackRun;
let lint: RuleOutput<MatrixLintRow>;

beforeAll(async () => {
  pack = await ingestPack();
  lint = unwrap(await matrixLint.run(pack.input));
}, 60_000);

describe("FR-48 matrix lint on the synthetic pack", () => {
  test("its findings are the labelled FR-48 findings", () => {
    const expected = pack.labels.findings.filter((finding) => finding.ruleId === "FR-48");
    expect(expected.length).toBeGreaterThan(0);
    expect(sortedJson(lint.findings.map(comparable))).toEqual(sortedJson(expected.map(comparable)));
  });

  test("every problem is a row with its severity; the errors block sealing", () => {
    expect(lint.rows).toHaveLength(lint.findings.length);
    expect(new Set(lint.rows.map((row) => packPath(row.path)))).toEqual(
      new Set(["spreadsheets/qss-controls-annex.xlsx"]),
    );
    const copied = lint.rows.filter((row) => row.check === "copied-justification");
    expect(copied.map((row) => row.severity)).toEqual(["warning"]);
    expect(lintErrors(lint)).toBe(lint.rows.length - copied.length);
  });

  test("a firm's rule set switches checks off and adds its own", async () => {
    const lintRules: LintRuleSet = {
      severities: { "malformed-id": "off", "inconsistent-term": "warning" },
      checks: [
        {
          id: "cites-document",
          column: "evidence",
          pattern: "^[A-Z]{2,5}-\\d{3}$",
          when: "does-not-match",
          outcomes: ["Effective"],
          severity: "error",
          message: "An Effective row cites no document id as its evidence.",
        },
      ],
    };
    const firm = unwrap(await matrixLint.run({ ...pack.input, lintRules }));
    const checks = new Set(firm.rows.map((row) => row.check));
    expect(checks.has("malformed-id")).toBe(false);
    const cited = firm.findings.filter((finding) => finding.kind === "cites-document");
    expect(cited.map((finding) => finding.subject).sort()).toEqual([
      "ISM-0123",
      "ISM-1173",
      "ISM-1404",
      "ISM-1515",
      "ISM-1648",
    ]);
    expect(
      firm.rows.filter((row) => row.check === "inconsistent-term").map((r) => r.severity),
    ).toEqual(["warning", "warning"]);
  });

  test("its output records that the rules engine produced it (FR-50)", () => {
    expect(lint.engine).toEqual({ kind: "rules", ruleId: "FR-48", version: 1 });
  });
});
