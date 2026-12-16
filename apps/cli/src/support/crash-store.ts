import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CrashReport, MAX_SHOWN_CRASHES, type SupportReport } from "@aa/core";

/** Crash reports live in `<data-root>/crash-reports/`, one JSON file each. */
export const CRASH_REPORTS_DIR = "crash-reports";
/** A crash report is a few KiB; a larger file is not one and is never read whole. */
const MAX_REPORT_BYTES = 64 * 1024;

export const crashReportsDir = (dataRoot: string): string => join(dataRoot, CRASH_REPORTS_DIR);

/**
 * Saves a crash report as `<data-root>/crash-reports/crash-<uuidv7>.json`: folder mode 0700, file
 * mode 0600, never over an existing file. The report holds no client data by construction
 * (`buildCrashReport`), so it is the one thing `aa` writes in clear outside an engagement besides
 * its metadata. Returns the file's path, or undefined if it could not be written. Never throws.
 */
export function saveCrashReport(dataRoot: string, report: CrashReport): string | undefined {
  try {
    const dir = crashReportsDir(dataRoot);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = join(dir, `crash-${Bun.randomUUIDv7()}.json`);
    writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    return path;
  } catch {
    return undefined;
  }
}

/** One file, if it is a regular file of a crash report's size that parses as a `CrashReport`. */
function readOne(path: string): CrashReport | undefined {
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size > MAX_REPORT_BYTES) return undefined;
    const parsed = CrashReport.safeParse(JSON.parse(readFileSync(path, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The crash reports under the data root, newest first, at most `MAX_SHOWN_CRASHES`. Each file is
 * checked against the strict `CrashReport` schema, so a file that was edited to hold anything
 * else (a message, a path, an extra field) is counted as unreadable and never shown.
 */
export function readCrashReports(dataRoot: string): SupportReport["crashes"] {
  let names: string[];
  try {
    names = readdirSync(crashReportsDir(dataRoot)).filter((name) => name.endsWith(".json"));
  } catch {
    return { total: 0, unreadable: 0, shown: [] };
  }
  const reports = names
    .map((name) => readOne(join(crashReportsDir(dataRoot), name)))
    .filter((report) => report !== undefined);
  reports.sort((a, b) => Temporal.Instant.compare(b.at, a.at));
  return {
    total: names.length,
    unreadable: names.length - reports.length,
    shown: reports.slice(0, MAX_SHOWN_CRASHES),
  };
}
