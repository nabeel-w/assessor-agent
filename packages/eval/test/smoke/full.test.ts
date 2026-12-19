import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { byCodeUnit, EvalReport } from "@aa/core";
import { reportMarkdown, runEval, scoreRun } from "#src/index.ts";
import { ingestPack } from "../rules/pack-engagement.ts";
import { stubRunPlan } from "./pack-plan.ts";

/**
 * The full evaluation suite (P4-T4): every labelled control with the stub model and the real
 * guards, and every rule. It runs in CI's nightly and manual runs (AA_SLOW_TESTS=1), which keep
 * its run and report as a build artefact: the run's JSON and the report's JSON and Markdown are
 * written to AA_EVAL_REPORT_DIR when it is set, before the checks, so a failing night keeps its
 * results too. Only synthetic pack data is written.
 */

const SLOW = process.env.AA_SLOW_TESTS === "1";
const REPORT_DIR = process.env.AA_EVAL_REPORT_DIR;

describe.skipIf(!SLOW)("full evaluation suite with the stub model (nightly)", () => {
  test("it assesses every labelled control and writes its report", async () => {
    const pack = await ingestPack();
    const ids = pack.labels.controls.map((label) => label.ismId).sort(byCodeUnit);
    const run = unwrap(await runEval(stubRunPlan(pack, ids, false)));
    const report = scoreRun(pack.labels, run);
    if (REPORT_DIR !== undefined && REPORT_DIR !== "") {
      await Bun.write(join(REPORT_DIR, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
      await Bun.write(join(REPORT_DIR, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
      await Bun.write(join(REPORT_DIR, "report.md"), reportMarkdown(report));
    }
    expect(EvalReport.safeParse(report).success).toBe(true);
    expect(run.controlScope).toBeUndefined();
    expect(report.controls?.scored).toEqual(ids);
    expect(report.controls?.outcomeAgreement.value).toBe(1);
    // Every real citation is precise; the last control's made-up one counts against it (#144).
    const precision = report.controls?.citationPrecision;
    expect(report.controls?.unresolvedCitations).toBe(1);
    expect(precision?.hits).toBe((precision?.total ?? 0) - 1);
    expect(report.findings?.recall.value).toBe(1);
  }, 120_000);
});
