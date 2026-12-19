import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { CrashReport, MAX_KEPT_CRASHES, MAX_SHOWN_CRASHES, type SupportReport } from "@aa/core";

/** Crash reports live in `<data-root>/crash-reports/`, one JSON file each. */
export const CRASH_REPORTS_DIR = "crash-reports";
/** A crash report is a few KiB; a larger file is not one and is never read whole. */
const MAX_REPORT_BYTES = 64 * 1024;
/** How many tries a save makes for a free name, when crashes race on the same day. */
const MAX_NAME_TRIES = 8;

/** `crash-<day>-<n>.json`: the UTC day of the crash and its number that day, from 1. */
const REPORT_NAME = /^crash-(\d{4}-\d{2}-\d{2})-(\d{1,6})\.json$/;
/** Any report file, older formats included (`crash-<uuidv7>.json`, before #119). */
const isReportFile = (name: string) => name.startsWith("crash-") && name.endsWith(".json");

export const crashReportsDir = (dataRoot: string): string => join(dataRoot, CRASH_REPORTS_DIR);

/** A key that sorts report files oldest first; older formats sort before every current one. */
function ageKey(name: string): string {
  const match = REPORT_NAME.exec(name);
  return match === null ? `0 ${name}` : `1 ${match[1]} ${match[2]?.padStart(6, "0")}`;
}

const byAge = (a: string, b: string) => (ageKey(a) < ageKey(b) ? -1 : 1);

/** The next free number for a report of `day`, given the folder's names. */
function nextNumber(names: readonly string[], day: string): number {
  const taken = names.map((name) => REPORT_NAME.exec(name)).filter((m) => m?.[1] === day);
  return Math.max(0, ...taken.map((m) => Number(m?.[2]))) + 1;
}

/** Removes the oldest report files beyond `MAX_KEPT_CRASHES`. Never throws. */
function pruneOldest(dir: string): void {
  try {
    const names = readdirSync(dir).filter(isReportFile).sort(byAge);
    for (const name of names.slice(0, Math.max(0, names.length - MAX_KEPT_CRASHES))) {
      rmSync(join(dir, name), { force: true });
    }
  } catch {
    // Pruning is housekeeping; the report itself was saved.
  }
}

/**
 * Saves a crash report as `<data-root>/crash-reports/crash-<day>-<n>.json`: folder mode 0700, file
 * mode 0600, never over an existing file. The report holds no client data by construction
 * (`buildCrashReport`), so it is the one thing `aa` writes in clear outside an engagement besides
 * its metadata (BUILD-SPEC, Data security). Its name and its file times say only the day, as the
 * report does, and the oldest reports beyond `MAX_KEPT_CRASHES` are removed (#119). Returns the
 * file's path, or undefined if it could not be written. Never throws.
 */
export function saveCrashReport(dataRoot: string, report: CrashReport): string | undefined {
  try {
    const dir = crashReportsDir(dataRoot);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const day = new Date(`${report.at}T00:00:00Z`);
    for (let attempt = 0; attempt < MAX_NAME_TRIES; attempt += 1) {
      const path = join(dir, `crash-${report.at}-${nextNumber(readdirSync(dir), report.at)}.json`);
      try {
        writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: "wx" });
      } catch (cause) {
        if ((cause as { code?: unknown }).code === "EEXIST") continue;
        return undefined;
      }
      utimesSync(path, day, day);
      pruneOldest(dir);
      return path;
    }
    return undefined;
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
 * else (a message, a path, an extra field), or one of an older format, is counted as unreadable
 * and never shown.
 */
export function readCrashReports(dataRoot: string): SupportReport["crashes"] {
  let names: string[];
  try {
    names = readdirSync(crashReportsDir(dataRoot)).filter((name) => name.endsWith(".json"));
  } catch {
    return { total: 0, unreadable: 0, shown: [] };
  }
  const reports = names
    .sort(byAge)
    .reverse()
    .map((name) => readOne(join(crashReportsDir(dataRoot), name)))
    .filter((report) => report !== undefined);
  return {
    total: names.length,
    unreadable: names.length - reports.length,
    shown: reports.slice(0, MAX_SHOWN_CRASHES),
  };
}
