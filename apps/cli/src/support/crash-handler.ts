import { EXIT_CODE, systemClock } from "@aa/core";
import { dataRootFrom, type Env } from "#src/data-root.ts";
import { buildCrashReport, type CrashContext } from "#src/support/crash-report.ts";
import { saveCrashReport } from "#src/support/crash-store.ts";
import { processHost } from "#src/support/host-facts.ts";
import { VERSION } from "#src/version.ts";

/** What the crash path needs; `processCrashDeps` gives the real ones, tests give their own. */
export interface CrashDeps {
  readonly context: CrashContext;
  /** The data root the report is saved under; undefined saves nothing (the parse child). */
  readonly dataRoot: string | undefined;
  readonly writeStderr: (text: string) => void;
}

const DATA_DIR_FLAG = "--data-dir";

/**
 * The data root the crashed command was using: its `--data-dir` if it had one, else the
 * environment's or the platform default. Read from the raw arguments, because the crash can come
 * before or after commander parsed them.
 */
export function crashDataRoot(args: readonly string[], env: Env): string {
  const at = args.indexOf(DATA_DIR_FLAG);
  const inline = args.find((arg) => arg.startsWith(`${DATA_DIR_FLAG}=`));
  const option = at >= 0 ? args[at + 1] : inline?.slice(DATA_DIR_FLAG.length + 1);
  return dataRootFrom(option === "" ? undefined : option, env);
}

/**
 * Reports a crash without any client data: builds the redacted report, saves it under the data
 * root and tells the user where it is and that nothing was sent. If it cannot be saved, one line
 * says so; the first line already names the error and its code (#119). Never throws.
 */
export function reportCrash(error: unknown, deps: CrashDeps): void {
  const report = buildCrashReport(error, deps.context);
  const code = report.error.code === undefined ? "" : `, ${report.error.code}`;
  const lines = [`aa: internal error (${report.error.name}${code})`];
  const path = deps.dataRoot === undefined ? undefined : saveCrashReport(deps.dataRoot, report);
  if (path !== undefined) {
    lines.push(
      `aa: a crash report with no client data was saved to ${path}`,
      "aa: nothing was sent anywhere; run `aa support` to prepare an issue report (SUPPORT.md)",
    );
  } else if (deps.dataRoot !== undefined) {
    lines.push(
      "aa: the crash report could not be saved; run `aa support` to prepare an issue report (SUPPORT.md)",
    );
  }
  try {
    deps.writeStderr(`${lines.join("\n")}\n`);
  } catch {
    // Nowhere left to report to; the exit code still says it crashed.
  }
}

/** The real crash dependencies for this process; `saveReport` false for the parse child. */
export function processCrashDeps(saveReport: boolean): CrashDeps {
  const args = process.argv.slice(2);
  let dataRoot: string | undefined;
  try {
    dataRoot = saveReport ? crashDataRoot(args, process.env) : undefined;
  } catch {
    dataRoot = undefined;
  }
  return {
    context: { host: processHost(VERSION), args, clock: systemClock },
    dataRoot,
    writeStderr: (text) => void process.stderr.write(text),
  };
}

/**
 * Routes an uncaught exception or an unhandled rejection to `reportCrash` and exits with the
 * internal-error code, in place of Bun's default, which prints the error's message and stack
 * (and so could print evidence text or a file name).
 */
export function installCrashHandlers(deps: CrashDeps): void {
  const onCrash = (error: unknown): void => {
    reportCrash(error, deps);
    process.exit(EXIT_CODE.internal);
  };
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);
}
