import { describe, expect, test } from "bun:test";
import { aaError, type EvalRunInfo, err, ok } from "@aa/core";
import { type ControlAssessment, type EvalRunPlan, type RunMeasures, runEval } from "#src/index.ts";
import { passingGuards } from "./support/runs.ts";

const info: EvalRunInfo = {
  label: "unit",
  provider: "llama-cpp",
  model: "stub",
  serverVersion: null,
  promptVersions: { propose: "stub@1" },
  startedAt: "2026-12-16T00:00:00Z",
};

/** A clock that moves 5 ms per reading, and a peak memory that grows by 1 MiB per reading. */
function steppingMeasures(): RunMeasures {
  let ms = 0;
  let rss = 0;
  return { now: () => (ms += 5), peakRssBytes: () => (rss += 1024 * 1024) };
}

const effective = (ismId: string): ControlAssessment => ({
  ismId,
  status: "proposed",
  outcome: "Effective",
  citations: [{ path: "plans/ssp.docx", quote: "The plan covers the system." }],
  guards: passingGuards(),
});

const plan = (overrides: Partial<EvalRunPlan>): EvalRunPlan => ({
  info,
  controls: { ids: ["ISM-0001", "ISM-0002"], assess: async (id) => effective(id) },
  ...overrides,
});

describe("runEval", () => {
  test("assesses each control in order and records its time and peak memory", async () => {
    const run = await runEval(plan({}), steppingMeasures());
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.value.controls?.map((c) => c.ismId)).toEqual(["ISM-0001", "ISM-0002"]);
    expect(run.value.controls?.map((c) => c.durationMs)).toEqual([5, 5]);
    expect(run.value.controls?.map((c) => c.peakRssBytes)).toEqual([1024 * 1024, 2 * 1024 * 1024]);
    expect(run.value.controlScope).toBeUndefined();
    expect(run.value.findings).toBeUndefined();
  });

  test("measures real time and memory by default", async () => {
    const run = await runEval(plan({}));
    expect(run.ok && run.value.controls?.every((c) => (c.peakRssBytes ?? 0) > 0)).toBe(true);
  });

  test("a control whose assessment throws is recorded as failed and the run goes on", async () => {
    const run = await runEval(
      plan({
        controls: {
          ids: ["ISM-0001", "ISM-0002"],
          assess: async (id) => {
            if (id === "ISM-0001") throw new Error("model server went away");
            return effective(id);
          },
        },
      }),
      steppingMeasures(),
    );
    expect(run.ok && run.value.controls?.map((c) => [c.status, c.outcome])).toEqual([
      ["failed", undefined],
      ["proposed", "Effective"],
    ]);
  });

  test("keeps the control scope and the findings, and a rules-only run has no controls", async () => {
    const finding = { ruleId: "FR-40", kind: "draft", subject: "plans/ssp.docx" } as const;
    const run = await runEval({
      info,
      controlScope: ["ISM-0001"],
      findings: async () => ok([finding]),
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.value.controls).toBeUndefined();
    expect(run.value.controlScope).toEqual(["ISM-0001"]);
    expect(run.value.findings).toEqual([finding]);
  });

  test("fails when the findings fail", async () => {
    const failure = aaError("INTERNAL_IO", "The store could not be read");
    const run = await runEval(plan({ findings: async () => err(failure) }));
    expect(run).toEqual(err(failure));
  });

  test("refuses a run that is not valid, such as two results for one control", async () => {
    const run = await runEval(
      plan({ controls: { ids: ["ISM-0001", "ISM-0001"], assess: async (id) => effective(id) } }),
    );
    expect(!run.ok && run.error.code).toBe("INTERNAL_UNEXPECTED");
  });
});
