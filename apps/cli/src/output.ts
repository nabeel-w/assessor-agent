import { type AaError, type AaErrorJson, exitCodeFor, type Result } from "@aa/core";
import { excerptOf } from "@aa/search";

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

/**
 * Bidi controls (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) and the line and
 * paragraph separators, which JSON leaves raw but which reorder or break a terminal line.
 */
const RAW_IN_JSON = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/g;

/**
 * A result as `--json` prints it: indented JSON with the characters above written as `\uXXXX`,
 * so a file name holding them cannot reorder the line when the JSON is shown; it parses to the
 * same value.
 */
export const jsonText = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(
    RAW_IN_JSON,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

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
    options.json === true ? `${jsonText(result.value)}\n` : renderText(result.value),
  );
}

/** Client text on one terminal-safe line (`excerptOf`): for the text views, never logged. */
export const shown = (text: string): string =>
  text === "" ? "" : excerptOf(text, { start: 0, end: text.length });
