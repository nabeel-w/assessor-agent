import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ControlRunResult, EvalReport, type EvalRun } from "@aa/core";
import fc from "fast-check";
import { parseRun, readRun, scoreRun } from "#src/index.ts";
import { packLabels } from "./support/pack/labels.ts";
import { passingGuards, perfectResult, perfectRun } from "./support/runs.ts";

const labels = packLabels();
const ids = labels.controls.map((c) => c.ismId);

const withControls = (controls: ControlRunResult[]): EvalRun => ({
  ...perfectRun(labels),
  controls,
});

describe("scoreRun", () => {
  test("a run that agrees with every label scores full marks", () => {
    const report = scoreRun(labels, perfectRun(labels));
    expect(EvalReport.safeParse(report).success).toBe(true);
    const controls = report.controls;
    expect(controls?.scored).toEqual([...ids].sort());
    expect(controls?.outcomeAgreement.value).toBe(1);
    expect(controls?.falseEffective).toMatchObject({ hits: 0, value: 0 });
    expect(controls?.citationPrecision.value).toBe(1);
    expect(controls?.citationRecall.value).toBe(1);
    expect(controls?.gapRecall.value).toBe(1);
    expect(controls?.guardFailure.value).toBe(0);
    expect(controls?.disagreements).toEqual([]);
    expect(controls?.timeMs?.count).toBe(ids.length);
    expect(controls?.peakRssBytes).toBeNull();
    expect(report.findings?.recall.value).toBe(1);
    expect(report.findings?.precision.value).toBe(1);
  });

  test('a run that says "Effective" to everything is caught by the false "Effective" rate', () => {
    const report = scoreRun(
      labels,
      withControls(
        labels.controls.map((label) => ({
          ...perfectResult(label),
          outcome: "Effective",
          citations: [],
        })),
      ),
    );
    const notEffective = labels.controls.filter((c) => c.outcome !== "Effective").length;
    expect(report.controls?.falseEffective).toEqual({
      hits: notEffective,
      total: notEffective,
      value: 1,
    });
    expect(report.controls?.unsupportedEffective).toBe(ids.length);
    expect(report.controls?.gapRecall.value).toBe(0);
    expect(report.controls?.citationPrecision.value).toBeNull();
    expect(report.controls?.citationRecall.value).toBe(0);
  });

  test("missing, failed, unlabelled and guard-failing controls are counted", () => {
    const [first, second, third, ...rest] = labels.controls;
    if (first === undefined || second === undefined || third === undefined) throw new Error();
    const { outcome: _o, quality: _q, ...failedBase } = perfectResult(second);
    const failed: ControlRunResult = { ...failedBase, status: "failed", citations: [] };
    const retried: ControlRunResult = {
      ...perfectResult(third),
      status: "needs-assessor",
      guards: [
        ...passingGuards(),
        { guard: "quote-match", attempt: 1, passed: false },
        { guard: "quote-match", attempt: 2, passed: false },
      ],
    };
    const stray = { ...perfectResult(first), ismId: "ISM-9999" };
    const report = scoreRun(
      labels,
      withControls([failed, retried, stray, ...rest.map((l) => perfectResult(l))]),
    );
    const controls = report.controls;
    expect(controls?.missing).toEqual([first.ismId]);
    expect(controls?.unlabelled).toEqual(["ISM-9999"]);
    expect(controls?.failed).toMatchObject({ hits: 1, total: ids.length });
    expect(controls?.needsAssessor).toMatchObject({ hits: 1, total: ids.length });
    expect(controls?.guardFailure.hits).toBe(2);
    const quoteMatch = controls?.guardsByName.find((g) => g.guard === "quote-match");
    expect(quoteMatch?.failures.hits).toBe(2);
    expect(controls?.disagreements.map((d) => d.ismId).sort()).toEqual(
      [first.ismId, second.ismId].sort(),
    );
    expect(controls?.outcomeAgreement.hits).toBe(ids.length - 2);
  });

  test("a citation of other text lowers precision and recall", () => {
    const label = labels.controls.find((c) => c.evidence.length > 0);
    if (label === undefined) throw new Error("the labels cite evidence");
    const wrong = {
      ...perfectResult(label),
      citations: [{ path: label.evidence[0]?.path ?? "", quote: "Synthetic words not in it." }],
    };
    const report = scoreRun(
      labels,
      withControls(labels.controls.map((l) => (l === label ? wrong : perfectResult(l)))),
    );
    const cited = labels.controls.reduce((n, c) => n + c.evidence.length, 0);
    expect(report.controls?.citationPrecision).toMatchObject({
      hits: cited - label.evidence.length,
      total: cited - label.evidence.length + 1,
    });
    expect(report.controls?.citationRecall.hits).toBe(cited - label.evidence.length);
  });

  test("a smoke subset is scored only on its scope", () => {
    const scope = ids.slice(0, 3);
    const run: EvalRun = {
      ...perfectRun(labels),
      controlScope: scope,
      controls: labels.controls.slice(0, 3).map((l) => perfectResult(l)),
    };
    const report = scoreRun(labels, run);
    expect(report.controls?.scored).toEqual([...scope].sort());
    expect(report.controls?.missing).toEqual([]);
    expect(report.controls?.outcomeAgreement.value).toBe(1);
  });

  test("a section the run did not produce is not measured", () => {
    const { controls: _c, findings: _f, ...bare } = perfectRun(labels);
    const report = scoreRun(labels, bare);
    expect(report.controls).toBeNull();
    expect(report.findings).toBeNull();
    expect(report.labels).toMatchObject({ controls: ids.length, findings: labels.findings.length });
  });

  test("outcome agreement counts exactly the controls that keep their label", () => {
    fc.assert(
      fc.property(
        fc.array(fc.boolean(), { minLength: ids.length, maxLength: ids.length }),
        (keep) => {
          const controls = labels.controls.map((label, i) =>
            keep[i]
              ? perfectResult(label)
              : {
                  ...perfectResult(label),
                  outcome: label.outcome === "Not assessed" ? "Not applicable" : "Not assessed",
                },
          ) as ControlRunResult[];
          const report = scoreRun(labels, withControls(controls));
          const kept = keep.filter(Boolean).length;
          expect(report.controls?.outcomeAgreement).toMatchObject({
            hits: kept,
            total: ids.length,
          });
          expect(report.controls?.disagreements).toHaveLength(ids.length - kept);
          expect(EvalReport.safeParse(report).success).toBe(true);
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("reading a run", () => {
  test("parseRun refuses text that is not JSON or not a run", () => {
    expect(parseRun("{").ok).toBe(false);
    expect(parseRun(JSON.stringify({ formatVersion: 2 })).ok).toBe(false);
    expect(parseRun(JSON.stringify(perfectRun(labels))).ok).toBe(true);
  });

  test("readRun reads a run file and reports a missing one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "aa-eval-run-"));
    try {
      const path = join(dir, "run.json");
      await Bun.write(path, JSON.stringify(perfectRun(labels)));
      const read = await readRun(path);
      expect(read.ok && read.value.run.label).toBe("perfect");
      const missing = await readRun(join(dir, "absent.json"));
      expect(!missing.ok && missing.error.code).toBe("USER_NOT_FOUND");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
