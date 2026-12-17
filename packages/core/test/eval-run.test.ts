import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { ControlRunResult, EvalReport, EvalRun, GuardCheck, normaliseQuote } from "#src/index.ts";

const result = {
  ismId: "ISM-9001",
  status: "proposed",
  outcome: "Effective",
  quality: "Good",
  citations: [{ path: "policies/a.md", quote: "Synthetic text." }],
  guards: [{ guard: "quote-match", attempt: 1, passed: true }],
  durationMs: 1200.5,
  peakRssBytes: 1024,
};

const run = {
  formatVersion: 1,
  run: {
    label: "synthetic run",
    provider: null,
    model: null,
    serverVersion: null,
    promptVersions: {},
    startedAt: "2026-12-16T00:00:00Z",
  },
  controls: [result],
};

describe("EvalRun", () => {
  test("accepts a run, and a run with neither section", () => {
    expect(EvalRun.safeParse(run).success).toBe(true);
    const { controls: _, ...rulesOnly } = run;
    expect(EvalRun.safeParse({ ...rulesOnly, findings: [] }).success).toBe(true);
    expect(EvalRun.safeParse(rulesOnly).success).toBe(true);
  });

  test("a control has an outcome exactly when it did not fail", () => {
    const { outcome: _, ...noOutcome } = result;
    expect(ControlRunResult.safeParse({ ...noOutcome, status: "failed" }).success).toBe(true);
    expect(ControlRunResult.safeParse(noOutcome).success).toBe(false);
    expect(ControlRunResult.safeParse({ ...result, status: "failed" }).success).toBe(false);
    expect(ControlRunResult.safeParse({ ...result, status: "needs-assessor" }).success).toBe(true);
  });

  test("names a provider exactly when it names a model", () => {
    const info = (provider: string | null, model: string | null) => ({
      ...run,
      run: { ...run.run, provider, model },
    });
    expect(EvalRun.safeParse(info("gemini", "synthetic-model")).success).toBe(true);
    expect(EvalRun.safeParse(info(null, "synthetic-model")).success).toBe(false);
    expect(EvalRun.safeParse(info("gemini", null)).success).toBe(false);
    expect(EvalRun.safeParse(info("made-up", "synthetic-model")).success).toBe(false);
  });

  test("rejects a control reported twice, unknown fields and a third attempt", () => {
    expect(EvalRun.safeParse({ ...run, controls: [result, result] }).success).toBe(false);
    expect(EvalRun.safeParse({ ...run, extra: 1 }).success).toBe(false);
    expect(GuardCheck.safeParse({ guard: "quote-match", attempt: 3, passed: true }).success).toBe(
      false,
    );
  });

  test("rejects a citation outside the pack and a finding kind no rule makes", () => {
    const outside = { ...result, citations: [{ path: "../secret.txt", quote: "x" }] };
    expect(EvalRun.safeParse({ ...run, controls: [outside] }).success).toBe(false);
    const finding = { ruleId: "FR-40", kind: "made-up", subject: "x" };
    expect(EvalRun.safeParse({ ...run, findings: [finding] }).success).toBe(false);
  });
});

describe("EvalReport", () => {
  test("a run with no sections reports null sections", () => {
    const report = {
      formatVersion: 1,
      run: run.run,
      labels: {
        organisation: "Synthetic organisation",
        signOff: { status: "pending-adviser" },
        controls: 1,
        findings: 0,
      },
      controls: null,
      findings: null,
    };
    expect(EvalReport.safeParse(report).success).toBe(true);
  });
});

describe("normaliseQuote", () => {
  test("collapses whitespace runs and trims the ends", () => {
    expect(normaliseQuote("  Logs are\n\tkept   for\r\n7 years. ")).toBe(
      "Logs are kept for 7 years.",
    );
  });

  test("is idempotent and leaves no whitespace run", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const once = normaliseQuote(text);
        expect(normaliseQuote(once)).toBe(once);
        expect(/\s{2,}|^\s|\s$/.test(once)).toBe(false);
      }),
    );
  });
});
