import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EvalComparison, type EvalLabels, EvalReport } from "@aa/core";
import {
  compareReports,
  comparisonMarkdown,
  HEADLINE_METRICS,
  readLabels,
  readRun,
  reportMarkdown,
  scoreRun,
} from "#src/index.ts";
import { GOLDEN_DIR, LABELS_DIR, RUNS_DIR } from "./support/pack/fixtures.ts";
import { perfectRun } from "./support/runs.ts";

/**
 * The two committed example runs are scored and compared, and every output is checked byte for
 * byte against its golden file, so any change to a metric or to the report's layout shows in
 * the diff of `fixtures/golden`.
 */

const golden = (name: string) => Bun.file(join(GOLDEN_DIR, name)).text();
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

async function committedLabels(): Promise<EvalLabels> {
  const read = await readLabels(LABELS_DIR);
  if (!read.ok) throw new Error(read.error.message);
  return read.value;
}

async function reportOn(labels: EvalLabels, name: string): Promise<EvalReport> {
  const run = await readRun(join(RUNS_DIR, `${name}.json`));
  if (!run.ok) throw new Error(run.error.message);
  return scoreRun(labels, run.value);
}

describe("golden reports", () => {
  for (const name of ["baseline", "candidate"]) {
    test(`the ${name} run gives its golden JSON and Markdown report`, async () => {
      const report = await reportOn(await committedLabels(), name);
      expect(EvalReport.parse(report)).toEqual(report);
      expect(json(report)).toBe(await golden(`${name}.report.json`));
      expect(reportMarkdown(report)).toBe(await golden(`${name}.report.md`));
    });
  }

  test("comparing the two runs gives the golden comparison", async () => {
    const labels = await committedLabels();
    const comparison = compareReports(
      await reportOn(labels, "baseline"),
      await reportOn(labels, "candidate"),
    );
    expect(EvalComparison.parse(comparison)).toEqual(comparison);
    expect(json(comparison)).toBe(await golden("comparison.json"));
    expect(comparisonMarkdown(comparison)).toBe(await golden("comparison.md"));
  });
});

describe("compareReports", () => {
  test("a report compared with itself changes nothing and blocks nothing", async () => {
    const report = scoreRun(await committedLabels(), perfectRun(await committedLabels()));
    const comparison = compareReports(report, report);
    expect(comparison.metrics.map((m) => m.metric)).toEqual(HEADLINE_METRICS.map((m) => m.id));
    expect(comparison.metrics.every((m) => m.verdict === "same" || m.verdict === "n/a")).toBe(true);
    expect(comparison.metrics.find((m) => m.metric === "peak-rss-max-bytes")?.verdict).toBe("n/a");
    expect(comparison).toMatchObject({ fixed: [], broken: [], releaseBlocked: false });
  });

  test('a worse false "Effective" rate blocks a release, and the controls that broke are named', async () => {
    const labels = await committedLabels();
    const comparison = compareReports(
      await reportOn(labels, "candidate"),
      await reportOn(labels, "baseline"),
    );
    const falseEffective = comparison.metrics.find((m) => m.metric === "false-effective");
    expect(falseEffective).toMatchObject({ base: 0.1, head: 0.2, delta: 0.1, verdict: "worse" });
    expect(comparison.releaseBlocked).toBe(true);
    expect(comparison.broken).toEqual(["ISM-0043", "ISM-0974", "ISM-1647", "ISM-1690"]);
    expect(comparison.fixed).toEqual(["ISM-1490"]);
    expect(comparisonMarkdown(comparison)).toContain("**Release gate: blocked.**");
  });

  test("lower time is better, and a gating metric head does not measure blocks (#130)", async () => {
    const labels = await committedLabels();
    const fast = perfectRun(labels);
    const slow = {
      ...fast,
      controls: (fast.controls ?? []).map((c) => ({ ...c, durationMs: c.durationMs * 2 })),
    };
    const { controls: _, ...rulesOnly } = fast;
    const timed = compareReports(scoreRun(labels, slow), scoreRun(labels, fast));
    expect(timed.metrics.find((m) => m.metric === "time-p50-ms")?.verdict).toBe("better");
    const partial = compareReports(scoreRun(labels, fast), scoreRun(labels, rulesOnly));
    expect(partial.metrics.find((m) => m.metric === "outcome-agreement")?.verdict).toBe("n/a");
    expect(partial).toMatchObject({
      fixed: [],
      broken: [],
      notMeasured: ["false-effective", "citation-precision"],
      releaseBlocked: true,
    });
    expect(comparisonMarkdown(partial)).toContain("Head does not measure");
  });
});

describe("reportMarkdown", () => {
  test("escapes table cells and keeps a run's label on one line", async () => {
    const labels = await committedLabels();
    const run = perfectRun(labels);
    const report = scoreRun(labels, {
      ...run,
      run: { ...run.run, label: "two\nlines", model: "a|b" },
    });
    const markdown = reportMarkdown(report);
    expect(markdown.startsWith("# Evaluation report: two lines\n")).toBe(true);
    expect(markdown).toContain("| Model | a\\|b |");
    expect(markdown).toContain("Every scored control agrees with its label.");
  });
});
