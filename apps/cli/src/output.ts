import { type AaError, type AaErrorJson, exitCodeFor, type Result } from "@aa/core";

/** The output options every command takes. */
export interface OutputOptions {
  /** `--json`: one JSON document on stdout, for the result and for an error alike. */
  readonly json?: boolean | undefined;
}

/** An error as `--json` prints it: its code and fixed message, never its cause. */
export const errorJson = (error: AaError): AaErrorJson => ({
  code: error.code,
  message: error.message,
});

/**
 * The CLI's one error path. Sets the exit code from the error's code (Appendix B). With `--json`,
 * prints one `AaErrorJson` document on stdout, so `aa … --json | jq` always gets JSON; otherwise
 * prints the fixed message on stderr. Never prints the error's `cause`.
 */
export function reportError(error: AaError, { json }: OutputOptions): void {
  if (json === true) {
    process.stdout.write(`${JSON.stringify(errorJson(error))}\n`);
  } else {
    process.stderr.write(`aa: ${error.message} (${error.code})\n`);
  }
  process.exitCode = exitCodeFor(error.code);
}

/** Prints a command's result: JSON with `--json`, else `renderText`; an error goes to `reportError`. */
export function writeResult<T>(
  result: Result<T>,
  options: OutputOptions,
  renderText: (value: T) => string,
): void {
  if (!result.ok) {
    reportError(result.error, options);
    return;
  }
  process.stdout.write(
    options.json === true ? `${JSON.stringify(result.value, null, 2)}\n` : renderText(result.value),
  );
}
