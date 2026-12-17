import { describe, expect, test } from "bun:test";
import { syntheticSnapshot } from "@aa/controls/testing";
import { ControlCoverageRow, RuleFinding } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import type { RuleDocument } from "#src/input.ts";
import { type CoverageInput, controlCoverage } from "#src/rules/control-coverage.ts";
import { document, inputOf } from "./support.ts";

const OLD = syntheticSnapshot("2000.01", [{ ismId: "ISM-0001" }, { ismId: "ISM-0002" }]);
const RELEASE = syntheticSnapshot("2000.06", [
  { ismId: "ISM-0002", revision: 3 },
  { ismId: "ISM-0003", applicability: ["S", "TS"] },
  { ismId: "ISM-0004" },
  { ismId: "ISM-0005" },
]);

const COVERAGE: CoverageInput = { release: RELEASE, earlier: [OLD], classification: "OS" };

const annex = (...rows: string[]) =>
  ["Annex", "Control\tTopic\tRevision\tStatus", ...rows].join("\n");

const run = async (coverage: CoverageInput, ...documents: RuleDocument[]) =>
  unwrap(await controlCoverage.run({ ...inputOf(...documents), coverage }));

const kinds = (output: Awaited<ReturnType<typeof run>>) =>
  output.findings.map((finding) => [finding.kind, finding.subject]);

describe("FR-43 control coverage", () => {
  test("a control in the classification's baseline that no annex lists is not covered", async () => {
    const output = await run(
      COVERAGE,
      document("annex.xlsx", [annex("ism-0002\tA\t3\tEffective", "ISM 0004\tB\t\tEffective")]),
    );
    expect(output.findings).toEqual([
      {
        ruleId: "FR-43",
        kind: "not-covered",
        subject: "ISM-0005",
        paths: ["annex.xlsx"],
        quotes: [],
        detail: "In scope for the assessment but absent from the client's annex.",
      },
    ]);
    expect(output.rows.map((row) => [row.ismId, row.listedAs, row.state])).toEqual([
      ["ISM-0002", "ism-0002", "covered"],
      ["ISM-0004", "ISM 0004", "covered"],
      ["ISM-0005", undefined, "not-covered"],
    ]);
  });

  test("listed ids are checked against the pinned release, quoting the annex", async () => {
    const output = await run(
      COVERAGE,
      document("annex.xlsx", [
        annex(
          "0001\tRescinded\t1\tEffective",
          "ISM-0002\tOld revision\t2\tEffective",
          "ISM-0003\tSecret only\t1\tEffective",
          "ISM-0004\tFine\t1\tEffective",
          "ISM-0005\tFine\t\tEffective",
          "ISM-9999\tUnknown\t1\tEffective",
          "Section 2\tnot a control",
        ),
      ]),
    );
    expect(kinds(output)).toEqual([
      ["rescinded-control", "ISM-0001"],
      ["revision-changed", "ISM-0002"],
      ["not-applicable", "ISM-0003"],
      ["unknown-control", "ISM-9999"],
    ]);
    expect(output.findings[0]?.quotes).toEqual([{ path: "annex.xlsx", quote: "0001" }]);
    expect(output.findings[0]?.detail).toContain("release 2000.01 has it");
    expect(output.findings[1]?.detail).toBe(
      "The annex gives revision 2; the pinned ISM release (2000.06) is at revision 3.",
    );
    expect(output.rows.find((row) => row.ismId === "ISM-0003")?.inScope).toBe(false);
  });

  test("without earlier releases a dropped id is unknown; a given scope replaces the baseline", async () => {
    const output = await run(
      { release: RELEASE, classification: "S", scope: ["ISM-0003", "ISM-0005"] },
      document("a.csv", ["Identifier\tStatement\nISM-0001\tx\nISM-0003\ty\nISM-0004\tz"]),
    );
    expect(kinds(output)).toEqual([
      ["unknown-control", "ISM-0001"],
      ["not-covered", "ISM-0005"],
    ]);
    expect(output.rows.find((row) => row.ismId === "ISM-0004")?.state).toBe("listed-out-of-scope");
  });

  test("with no annex in the evidence, every control in scope is not covered", async () => {
    const output = await run(
      { ...COVERAGE, scope: ["ISM-0004"] },
      document("notes.txt", ["Control ISM-0004 is mentioned in prose only."]),
    );
    expect(output.findings).toMatchObject([
      {
        kind: "not-covered",
        subject: "ISM-0004",
        paths: [],
        detail: expect.stringContaining("no control annex"),
      },
    ]);
  });

  test("records the rules engine; without its configuration the rule is skipped, not guessed", async () => {
    const output = await run(COVERAGE);
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-43", version: 1 });
    expect(output.table.headers[0]).toBe("Control");
    expect(output.skippedFor).toBeUndefined();
    const skipped = unwrap(
      await controlCoverage.run(
        inputOf(document("annex.xlsx", [annex("ISM-0005\tA\t\tEffective")])),
      ),
    );
    expect(skipped).toMatchObject({ skippedFor: "coverage", rows: [], findings: [] });
  });

  test("each control gets one row; every in-scope control is covered or flagged", async () => {
    const id = fc.integer({ min: 1, max: 6 }).map((n) => `ISM-000${n}`);
    const form = fc.constantFrom("", "ism-", "ISM ");
    const lines = fc.array(fc.tuple(form, id), { maxLength: 8 });
    await fc.assert(
      fc.asyncProperty(lines, async (listed) => {
        const rows = listed.map(([prefix, ismId]) => `${prefix}${ismId.slice(4)}\tTopic`);
        const output = await run(COVERAGE, document("annex.csv", [annex(...rows)]));
        for (const row of output.rows) ControlCoverageRow.parse(row);
        for (const finding of output.findings) RuleFinding.parse(finding);
        const ids = output.rows.map((row) => row.ismId);
        expect(new Set(ids).size).toBe(ids.length);
        const listedIds = new Set(listed.map(([, ismId]) => ismId));
        for (const row of output.rows.filter((r) => r.inScope)) {
          expect(row.state === "not-covered").toBe(!listedIds.has(row.ismId));
        }
      }),
      { numRuns: 100 },
    );
  });
});
