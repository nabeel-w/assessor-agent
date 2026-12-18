import { writeFileSync } from "node:fs";
import { aaError, ok, type SupportReport } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { detectLibc } from "#src/doctor/libc.ts";
import { type DoctorDeps, doctorDepsOf, runDoctor } from "#src/doctor/run.ts";
import { JSON_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { readCrashReports } from "#src/support/crash-store.ts";
import { processHost } from "#src/support/host-facts.ts";
import { buildSupportReport, renderSupportMarkdown } from "#src/support/issue-report.ts";
import { VERSION } from "#src/version.ts";

const OUT_EXISTS = aaError("USER_CONFLICT", "--out names a file that already exists");
const OUT_FAILED = aaError("INTERNAL_IO", "could not write the --out file");

/** The issue report: versions, platform, offline doctor statuses and redacted crash reports. */
export async function prepareSupportReport(
  dataRoot: string,
  deps: DoctorDeps,
): Promise<SupportReport> {
  const doctor = await runDoctor({ ...deps, offline: true, dataRoot });
  return buildSupportReport({
    host: processHost(VERSION),
    libc: detectLibc(process.platform),
    checks: doctor.checks,
    crashes: readCrashReports(dataRoot),
  });
}

/**
 * `aa support [--out <path>] [--json] [--data-dir <path>]` (P7-T3, SR-2): prepares an issue
 * report with no client data (versions, platform, offline doctor statuses, redacted crash
 * reports) and prints it, or saves it where the user says. It never sends anything: the user reads
 * it and pastes it into an issue themselves.
 */
export function registerSupport(program: Command, deps: CommandDeps): void {
  program
    .command("support")
    .description("prepare an issue report with no client data; nothing is sent")
    .option("--out <path>", "save the report to a new file instead of printing it")
    .option("--json", JSON_HELP)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .action(async (options) => {
      const dataRoot = dataRootFrom(options.dataDir, process.env);
      const report = await prepareSupportReport(dataRoot, doctorDepsOf(deps));
      if (options.out === undefined) {
        writeResult(ok(report), options, renderSupportMarkdown);
        return;
      }
      const text =
        options.json === true
          ? `${JSON.stringify(report, null, 2)}\n`
          : renderSupportMarkdown(report);
      try {
        writeFileSync(options.out, text, { mode: 0o600, flag: "wx" });
      } catch (error) {
        const exists = (error as { code?: unknown }).code === "EEXIST";
        reportError(exists ? OUT_EXISTS : OUT_FAILED, options);
        return;
      }
      process.stderr.write(
        `aa: saved to ${options.out}; nothing was sent. Read it, then paste it into a new issue.\n`,
      );
    });
}
