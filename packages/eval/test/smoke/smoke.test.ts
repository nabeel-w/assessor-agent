import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import { EvalReport, type EvalRun } from "@aa/core";
import { runEval, SMOKE_CONTROLS, scoreRun, smokeScope } from "#src/index.ts";
import { ingestPack, type PackRun } from "../rules/pack-engagement.ts";
import { stubAnswers, stubRunPlan } from "./pack-plan.ts";

/**
 * The evaluation smoke run of `bun run verify` (P4-T4, SR-11): the synthetic pack is ingested,
 * the rules run, and the smoke subset is assessed with the stub model and the real guards, then
 * scored by the metrics harness. It must finish in under a minute, offline.
 */

const BUDGET_MS = 60_000;

let pack: PackRun;
let scope: string[];
let run: EvalRun;
let report: EvalReport;
let elapsedMs: number;

beforeAll(async () => {
  const start = performance.now();
  pack = await ingestPack();
  scope = smokeScope(pack.labels);
  run = unwrap(await runEval(stubRunPlan(pack, scope, true)));
  report = scoreRun(pack.labels, run);
  elapsedMs = performance.now() - start;
}, BUDGET_MS);

describe("evaluation smoke run with the stub model", () => {
  test("it finishes within its one-minute budget", () => {
    expect(elapsedMs).toBeLessThan(BUDGET_MS);
  });

  test("it assesses the smoke subset, and the report scores exactly that subset", () => {
    expect(scope).toHaveLength(SMOKE_CONTROLS);
    expect(run.controlScope).toEqual(scope);
    expect(EvalReport.safeParse(report).success).toBe(true);
    expect(report.controls?.scored).toEqual(scope);
    expect(report.controls?.missing).toEqual([]);
    expect(report.controls?.unlabelled).toEqual([]);
  });

  test("the stub's labelled answers agree with every label and raise no false Effective", () => {
    const controls = report.controls;
    expect(controls?.outcomeAgreement).toMatchObject({ hits: SMOKE_CONTROLS, value: 1 });
    expect(controls?.falseEffective.hits).toBe(0);
    expect(controls?.unsupportedEffective).toBe(0);
    expect(controls?.gapRecall.value).toBe(1);
    expect(controls?.failed.hits).toBe(0);
  });

  test("every real citation is precise, a made-up one counts against precision (#144), and only quotes the stub could not find are unrecalled", () => {
    const citations = [...stubAnswers(pack, scope).values()].flatMap((a) => a.draft.citations);
    const cited = citations.filter((c) => c.chunkId !== "no-such-chunk");
    const madeUp = citations.length - cited.length;
    expect(madeUp).toBeGreaterThan(0);
    const labelled = pack.labels.controls
      .filter((label) => scope.includes(label.ismId))
      .flatMap((label) => label.evidence);
    expect(report.controls?.unresolvedCitations).toBe(madeUp);
    expect(report.controls?.citationPrecision).toMatchObject({
      hits: cited.length,
      total: cited.length + madeUp,
    });
    expect(report.controls?.citationRecall).toMatchObject({
      hits: cited.length,
      total: labelled.length,
    });
    const unfound = labelled.filter((quote) => !cited.some((c) => c.quote === quote.quote));
    expect(unfound.every((quote) => quote.path.startsWith("scans/"))).toBe(true);
  });

  test("the guards catch each faulty first draft, and the retry fixes all but the last", () => {
    const results = run.controls ?? [];
    const retried = results.filter((r) => r.guards.some((g) => g.attempt === 2));
    expect(retried.length).toBeGreaterThanOrEqual(SMOKE_CONTROLS / 4);
    for (const result of retried) {
      expect(result.guards.some((g) => g.attempt === 1 && !g.passed)).toBe(true);
    }
    const left = results.filter((r) => r.status === "needs-assessor").map((r) => r.ismId);
    expect(left).toEqual([scope[scope.length - 1] as string]);
    expect(report.controls?.needsAssessor.hits).toBe(1);
    expect(report.controls?.guardFailure.hits).toBeGreaterThan(0);
  });

  test("the rules find exactly the labelled findings", () => {
    expect(report.findings?.recall.value).toBe(1);
    expect(report.findings?.precision.value).toBe(1);
  });

  test("time and memory are measured for every control", () => {
    expect(report.controls?.timeMs?.count).toBe(SMOKE_CONTROLS);
    expect(report.controls?.peakRssBytes?.count).toBe(SMOKE_CONTROLS);
    expect(report.controls?.peakRssBytes?.max).toBeGreaterThan(0);
  });
});
