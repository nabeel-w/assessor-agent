import { expect, test } from "bun:test";
import { join } from "node:path";
import { EvalReport, type MatrixResult } from "@aa/core";
import { compareReports, matrixMarkdown } from "#src/index.ts";
import { GOLDEN_DIR } from "../support/pack/fixtures.ts";

/**
 * The matrix's comparison table, from the two committed golden reports as two tiers' entries,
 * checked byte for byte against `fixtures/golden/matrix.md`.
 */

const report = async (name: string) =>
  EvalReport.parse(await Bun.file(join(GOLDEN_DIR, `${name}.report.json`)).json());

test("the matrix table lists each entry's tier, model, server, prompts and metrics", async () => {
  const [baseline, candidate] = [await report("baseline"), await report("candidate")];
  const result: MatrixResult = {
    formatVersion: 1,
    dryRun: false,
    controls: candidate.controls?.scored ?? [],
    entries: [
      { label: "baseline", tier: "laptop", report: baseline, comparedWithFirst: null },
      {
        label: "candidate",
        tier: "gpu-server",
        report: candidate,
        comparedWithFirst: compareReports(baseline, candidate),
      },
    ],
  };
  const markdown = matrixMarkdown(result);
  expect(markdown).toBe(await Bun.file(join(GOLDEN_DIR, "matrix.md")).text());
  expect(
    matrixMarkdown({ ...result, dryRun: true, entries: result.entries.slice(0, 1) }),
  ).toContain("**Dry run.**");
});
