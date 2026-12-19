import {
  CliCommand,
  type ClockPort,
  CRASH_REPORT_FORMAT,
  CrashFrame,
  type CrashReport,
  definedFields,
  MAX_CRASH_FRAMES,
  only,
  REDACTED,
  reduceError,
  utcDate,
} from "@aa/core";
import { type HostInput, hostFacts } from "#src/support/host-facts.ts";

/** The facts a crash report is built from; `main.ts` passes the real ones. */
export interface CrashContext {
  readonly host: HostInput;
  /** The arguments after the runtime and the entry (`process.argv.slice(2)`). */
  readonly args: readonly string[];
  readonly clock: ClockPort;
}

/** `    at fn (file:line:col)` or `    at file:line:col`; the function name is not kept. */
const FRAME_LINE = /^ {4}at (?:.* \()?([^()]+):(\d+):(\d+)\)?$/;

/**
 * The stack frames below the error's own header. The header (`Name: message`) is cut off by
 * matching it exactly, so a message that spans lines can never pose as frames; when the stack does
 * not start with that header, no frame is kept. Each frame keeps file, line and column, and only
 * if the file is a source path from the release binary's source map (`CrashFrame`).
 */
export function stackFrames(error: unknown): CrashFrame[] {
  if (!(error instanceof Error) || typeof error.stack !== "string") return [];
  const header = error.message === "" ? error.name : `${error.name}: ${error.message}`;
  if (!error.stack.startsWith(`${header}\n`)) return [];
  const frames: CrashFrame[] = [];
  for (const line of error.stack.slice(header.length + 1).split("\n")) {
    const match = FRAME_LINE.exec(line);
    if (match === null) continue;
    const frame = only(CrashFrame, {
      file: match[1],
      line: Number(match[2]),
      column: Number(match[3]),
    });
    if (frame !== undefined) frames.push(frame);
    if (frames.length === MAX_CRASH_FRAMES) break;
  }
  return frames;
}

/** `read(error)`, or `fallback` if reading the error throws (a hostile getter or Proxy). */
function guarded<T>(read: (error: unknown) => T, error: unknown, fallback: T): T {
  try {
    return read(error);
  } catch {
    return fallback;
  }
}

/**
 * Builds a crash report that is redacted by design (P7-T3, SR-2): it is assembled field by field
 * from closed sets and narrow formats, never by copying the error, so no message, cause, path,
 * argument value or other free text can reach it. Of the arguments only the command name is kept,
 * and only if it is one of `aa`'s commands; of the time, only the UTC day (#119). Never throws.
 */
export function buildCrashReport(error: unknown, context: CrashContext): CrashReport {
  return {
    format: CRASH_REPORT_FORMAT,
    at: utcDate(context.clock.now()),
    ...hostFacts(context.host),
    ...definedFields({ command: only(CliCommand, context.args[0]) }),
    error: guarded(reduceError, error, { name: REDACTED }),
    frames: guarded(stackFrames, error, []),
  };
}
