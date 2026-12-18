import { type AaError, type AaErrorJson, aaError } from "@aa/core";
import type { MatrixOutput } from "#src/matrix/run.ts";

/**
 * Why controls failed in a matrix run, for the log: each failure is an error code and its fixed
 * message (never a key, an address or the model's words), so a run whose model calls all failed
 * says why instead of only scoring zero.
 */

interface EntryFailures {
  readonly label: string;
  readonly controls: number;
  readonly failed: readonly { ismId: string; failure: AaErrorJson | undefined }[];
}

function entryFailures(output: MatrixOutput): EntryFailures[] {
  return output.result.entries.map(({ label }, at) => {
    const controls = output.runs[at]?.controls ?? [];
    const failed = controls.filter((control) => control.status === "failed");
    return {
      label,
      controls: controls.length,
      failed: failed.map(({ ismId, failure }) => ({ ismId, failure })),
    };
  });
}

/** One line per failed control that has a reason, under a heading; empty when there is none. */
export function failureText(output: MatrixOutput): string {
  const lines = entryFailures(output).flatMap(({ label, failed }) =>
    failed.flatMap(({ ismId, failure }) =>
      failure === undefined ? [] : [`- ${label}, ${ismId}: ${failure.code}: ${failure.message}`],
    ),
  );
  return lines.length === 0 ? "" : `\nFailed controls:\n\n${lines.join("\n")}\n`;
}

/**
 * The error for the first entry whose every control failed, as such a run measured nothing about
 * the model; it takes the code and names the reason of that entry's first failure. Undefined when
 * every entry assessed at least one control.
 */
export function everyControlFailed(output: MatrixOutput): AaError | undefined {
  for (const { label, controls, failed } of entryFailures(output)) {
    if (controls === 0 || failed.length < controls) continue;
    const first = failed.find(({ failure }) => failure !== undefined)?.failure;
    const reason = first === undefined ? "" : `; the first reason: ${first.message}`;
    return aaError(
      first?.code ?? "INTERNAL_MODEL_UNAVAILABLE",
      `Every control failed for ${label}${reason}`,
    );
  }
  return undefined;
}
