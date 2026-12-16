import { describe, expect, test } from "bun:test";
import type { EvalFinding } from "@aa/core";
import { citationMatches } from "#src/index.ts";
import { findingMetrics } from "#src/metrics/findings.ts";

const label = { path: "policies/a.md", quote: "Logs are kept for seven years." };

describe("citationMatches", () => {
  test("matches the same file when one normalised quote contains the other", () => {
    expect(citationMatches({ ...label }, label)).toBe(true);
    expect(citationMatches({ ...label, quote: "Logs are\n  kept for seven years." }, label)).toBe(
      true,
    );
    expect(citationMatches({ ...label, quote: "kept for seven" }, label)).toBe(true);
    expect(
      citationMatches(
        { ...label, quote: "Retention. Logs are kept for seven years. Always." },
        label,
      ),
    ).toBe(true);
  });

  test("refuses another file, other words and an empty quote", () => {
    expect(citationMatches({ ...label, path: "policies/b.md" }, label)).toBe(false);
    expect(citationMatches({ ...label, quote: "Logs are kept for one year." }, label)).toBe(false);
    expect(citationMatches({ ...label, quote: " \n " }, label)).toBe(false);
  });
});

describe("findingMetrics", () => {
  const a: EvalFinding = { ruleId: "FR-40", kind: "draft", subject: "policies/a.md" };
  const b: EvalFinding = { ruleId: "FR-41", kind: "review-overdue", subject: "POL-002" };
  const c: EvalFinding = { ruleId: "FR-41", kind: "missing-document", subject: "IRP-001" };

  test("matches on rule, kind and subject, and counts a repeated finding once", () => {
    const wrongKind: EvalFinding = { ...b, kind: "certificate-expired" };
    const metrics = findingMetrics([a, b, c], [a, a, b, wrongKind]);
    expect(metrics.recall).toEqual({ hits: 2, total: 3, value: 0.666667 });
    expect(metrics.precision).toEqual({ hits: 2, total: 3, value: 0.666667 });
    expect(metrics.missed).toEqual([c]);
    expect(metrics.unexpected).toEqual([wrongKind]);
    expect(metrics.byRule.map((r) => [r.ruleId, r.recall.value, r.precision.value])).toEqual([
      ["FR-40", 1, 1],
      ["FR-41", 0.5, 0.5],
    ]);
  });

  test("leaves precision unmeasured when the rules found nothing", () => {
    const metrics = findingMetrics([a], []);
    expect(metrics.recall.value).toBe(0);
    expect(metrics.precision.value).toBeNull();
  });
});
