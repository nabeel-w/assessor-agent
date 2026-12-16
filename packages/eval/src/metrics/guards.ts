import { type ControlRunResult, type EvalRatio, type GuardFailures, GuardName } from "@aa/core";
import { ratioOf } from "#src/metrics/stats.ts";

/** Guard failure rate over every check the run made, and per guard (PRD SR-11). */
export function guardMetrics(results: readonly ControlRunResult[]): {
  overall: EvalRatio;
  byName: GuardFailures[];
} {
  const checks = results.flatMap((r) => r.guards);
  const failed = (check: { passed: boolean }) => !check.passed;
  return {
    overall: ratioOf(checks, failed),
    byName: GuardName.options.map((guard) => ({
      guard,
      failures: ratioOf(
        checks.filter((c) => c.guard === guard),
        failed,
      ),
    })),
  };
}
