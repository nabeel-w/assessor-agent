import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { ControlMatrixRow } from "@aa/core";
import { controlMatrix, type RuleOutput } from "@aa/rules";
import { expectLabelledFindings, labelledFindings } from "./golden.ts";
import { ingestPack, type PackRun, packPath } from "./pack-engagement.ts";

/**
 * FR-42 golden test: the client's controls annex of the ingested synthetic pack, read in its own
 * columns, as one row per control. Its findings are exactly the labelled FR-42 findings, and its
 * controls are the ones the FR-43 labels take it to list: the scope less the labelled gaps, plus
 * the labelled unknown control.
 */

const ANNEX = "spreadsheets/qss-controls-annex.xlsx";

let pack: PackRun;
let matrix: RuleOutput<ControlMatrixRow>;

beforeAll(async () => {
  pack = await ingestPack();
  matrix = unwrap(await controlMatrix.run(pack.input));
}, 60_000);

describe("FR-42 client control matrix on the synthetic pack", () => {
  test("its findings are the labelled FR-42 findings", () => {
    expectLabelledFindings(pack, matrix);
  });

  test("it reads only the annex, one row per control the FR-43 labels take it to list", () => {
    const coverage = labelledFindings(pack, "FR-43");
    const missing = coverage.filter((f) => f.kind === "not-covered").map((f) => f.subject);
    const unknown = coverage.filter((f) => f.kind === "unknown-control").map((f) => f.subject);
    const listed = [...pack.labels.pack.scope.filter((id) => !missing.includes(id)), ...unknown];
    expect(new Set(matrix.rows.map((row) => packPath(row.path)))).toEqual(new Set([ANNEX]));
    expect(matrix.rows.map((row) => row.ismId).sort()).toEqual(listed.sort());
  });

  test("the proposed mapping reads every column of the annex", () => {
    expect(matrix.rows.find((row) => row.ismId === "ISM-1546")).toEqual({
      path: matrix.rows[0]?.path ?? "",
      ismId: "ISM-1546",
      writtenAs: "1546",
      mapping: "proposed",
      title: "Authenticating users",
      status: "Effective",
      statement: "Every user signs in before using the system.",
      evidence: "SSP-001",
      quality: "Good",
      justification: "There is no anonymous access to the case platform.",
    });
  });

  test("a mapping the assessor confirmed is the one it reads with", async () => {
    const path = matrix.rows[0]?.path ?? "";
    const confirmed = unwrap(
      await controlMatrix.run({
        ...pack.input,
        columnMappings: [{ path, columns: { controlId: "Control", statement: "Justification" } }],
      }),
    );
    expect(confirmed.rows).toHaveLength(matrix.rows.length);
    expect(confirmed.rows.every((row) => row.mapping === "confirmed")).toBe(true);
    expect(confirmed.rows.find((row) => row.ismId === "ISM-1546")).toMatchObject({
      statement: "There is no anonymous access to the case platform.",
    });
    expect(confirmed.rows[0]?.title).toBeUndefined();
  });

  test("its output records that the rules engine produced it (FR-50)", () => {
    expect(matrix.engine).toEqual({ kind: "rules", ruleId: "FR-42", version: 1 });
  });
});
