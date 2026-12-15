import type { Outcome } from "#src/result.ts";

/** Set to "1" by `bun tools/spike/src/build.ts` through `define`; absent when run from source. */
export const COMPILED = process.env.AA_SPIKE_COMPILED === "1";

/**
 * A compiled-binary pass that only holds because build.ts applied a workaround is reported as
 * `workaround`, so the decision record shows that the product build needs the same change.
 */
export function compiledWorkaround(outcome: Outcome, buildChange: string): Outcome {
  if (!COMPILED || outcome.status !== "pass") return outcome;
  return {
    status: "workaround",
    detail: `${outcome.detail}; compiled build needs: ${buildChange}`,
  };
}
