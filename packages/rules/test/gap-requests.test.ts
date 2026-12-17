import { describe, expect, test } from "bun:test";
import { GapRequestRow, type RuleFinding } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import type { RuleOutput } from "#src/rule.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";
import { gapRequests } from "#src/rules/gap-requests.ts";
import { runRules } from "#src/run.ts";
import { inputOf, workbook } from "./support.ts";

/** Synthetic findings only (guardrail 6). */

const finding = (ruleId: RuleFinding["ruleId"], kind: string, subject: string): RuleFinding => ({
  ruleId,
  kind,
  subject,
  paths: [],
  quotes: [],
  detail: `Synthetic ${kind}.`,
});

/** An earlier output holding `findings` only. */
const earlier = (...findings: RuleFinding[]): RuleOutput => ({
  ruleId: "FR-41",
  title: "Earlier",
  engine: { kind: "rules", ruleId: "FR-41", version: 1 },
  rows: [],
  findings,
  table: { headers: [], rows: [] },
});

const BOOK = workbook("annex.xlsx", [
  [
    1,
    [
      ["Control", "Statement"],
      ["ISM-0001", "See POL-001 section 2."],
      ["ISM-0002", "Per POL-001 and IRP-001."],
      ["ISM-0003", "Done."],
    ],
  ],
]);
const SHEET = {
  ...BOOK,
  chunks: BOOK.chunks.map((chunk) => ({ ...chunk, cellRange: "A1:B4" })),
};

const drafted = async (...outputs: RuleOutput[]) => {
  const matrix = unwrap(await controlMatrix.run(inputOf(SHEET)));
  return unwrap(await gapRequests.run(inputOf(), [matrix, ...outputs]));
};

describe("FR-25 gap requests from the rules' findings", () => {
  test("a request per gap, linked to its controls, ranked by how many it would resolve", async () => {
    const output = await drafted(
      earlier(
        finding("FR-43", "not-covered", "ISM-0009"),
        finding("FR-41", "missing-document", "IRP-001"),
        finding("FR-44", "reference-missing", "POL-001 section 2"),
        finding("FR-40", "draft", "policies/a.docx"),
        finding("FR-41", "certificate-expired", "portal.example"),
      ),
    );
    expect(output.rows.map((row) => [row.rank, row.subject, row.ismIds])).toEqual([
      [1, "POL-001 section 2", ["ISM-0001", "ISM-0002"]],
      [2, "IRP-001", ["ISM-0002"]],
      [3, "ISM-0009", ["ISM-0009"]],
      [4, "portal.example", []],
    ]);
    expect(output.rows[1]?.question).toBe(
      "IRP-001: Synthetic missing-document. Please supply the evidence or explain.",
    );
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-45", version: 1 });
    expect(output.findings).toEqual([]);
  });

  test("with no rules before it there is nothing to ask", async () => {
    expect(unwrap(await gapRequests.run(inputOf())).rows).toEqual([]);
    expect(unwrap(await runRules([gapRequests], inputOf()))[0]?.rows).toEqual([]);
  });

  test("rows fit their schema and ranks run 1, 2, 3 whatever the findings", async () => {
    const kind = fc.constantFrom(
      "missing-document",
      "not-covered",
      "draft",
      "reference-unsupported",
    );
    const subject = fc.constantFrom("ISM-0001", "POL-001", "IRP-001 section 4", "x.txt");
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(kind, subject), { maxLength: 10 }), async (pairs) => {
        const output = await drafted(earlier(...pairs.map(([k, s]) => finding("FR-41", k, s))));
        for (const row of output.rows) GapRequestRow.parse(row);
        expect(output.rows.map((row) => row.rank)).toEqual(output.rows.map((_, i) => i + 1));
        const counts = output.rows.map((row) => row.ismIds.length);
        expect(counts).toEqual([...counts].sort((a, b) => b - a));
      }),
      { numRuns: 40 },
    );
  });
});
