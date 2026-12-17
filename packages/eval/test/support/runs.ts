import type { ControlLabel, ControlRunResult, EvalLabels, EvalRun, GuardCheck } from "@aa/core";
import { GuardName } from "@aa/core";

/** Every guard passing on the first attempt. */
export const passingGuards = (): GuardCheck[] =>
  GuardName.options.map((guard) => ({ guard, attempt: 1, passed: true }));

/** The result a perfect proposal would give for a labelled control. */
export function perfectResult(label: ControlLabel, durationMs = 1000): ControlRunResult {
  return {
    ismId: label.ismId,
    status: "proposed",
    outcome: label.outcome,
    ...(label.quality === undefined ? {} : { quality: label.quality }),
    citations: label.evidence.map(({ path, quote }) => ({ path, quote })),
    guards: passingGuards(),
    durationMs,
  };
}

/** A run that agrees with every label: every control's outcome and quote, every finding. */
export function perfectRun(labels: EvalLabels): EvalRun {
  return {
    formatVersion: 1,
    run: {
      label: "perfect",
      provider: "llama-cpp",
      model: "synthetic-model",
      serverVersion: null,
      promptVersions: { propose: "1.0.0" },
      startedAt: "2026-12-16T00:00:00Z",
    },
    controls: labels.controls.map((label, i) => perfectResult(label, 1000 + i)),
    findings: labels.findings.map(({ ruleId, kind, subject }) => ({ ruleId, kind, subject })),
  };
}
