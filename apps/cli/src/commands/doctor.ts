import { EXIT_CODE, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom, type Env } from "#src/data-root.ts";
import { checkEndpoint } from "#src/doctor/endpoint-check.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { type DoctorReport, hasFailedCheck } from "#src/doctor/report.ts";
import { type DoctorDeps, doctorDepsOf, runDoctor } from "#src/doctor/run.ts";
import { type OpenEngagement, withEngagement } from "#src/engagement/session.ts";
import { configReport } from "#src/model/config.ts";
import { ENGAGEMENT_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { shouldUseColor } from "#src/terminal.ts";

/** What `aa doctor` reads beyond the data folder. */
export interface DiagnoseRun extends DoctorDeps {
  readonly offline: boolean;
  readonly env: Env;
  readonly fixPermissions?: boolean;
}

/**
 * The doctor's report; with an open engagement, also its models (never a key) and, unless
 * offline, a probe of its model endpoint, the only network use.
 */
export async function diagnose(
  dataRoot: string,
  run: DiagnoseRun,
  engagement: OpenEngagement | undefined,
): Promise<DoctorReport> {
  const endpoint =
    engagement === undefined || run.offline ? undefined : await checkEndpoint(engagement, run.env);
  const report = await runDoctor({
    offline: run.offline,
    fixPermissions: run.fixPermissions === true,
    keyStore: run.keyStore,
    parseCommand: run.parseCommand,
    sandboxCheck: run.sandboxCheck,
    dataRoot,
    ...(endpoint !== undefined && { endpoint }),
  });
  if (engagement !== undefined) report.model = configReport(engagement);
  return report;
}

/**
 * `aa doctor [--offline] [--engagement <id>] [--json]` (P6-T4): reports platform facts and checks
 * the bundle, keychain, SQLite, data folder permissions, parse sandbox and OCR. With
 * `--engagement` it unlocks that engagement, shows its active model providers (never a key) and,
 * unless `--offline`, probes its model endpoint (reachable, TLS certificate valid); that probe is
 * the only network use. `--fix-permissions` first narrows every folder and file of the data root
 * that other users can open to owner only (POSIX; #161). Exits with the internal-error code when
 * a check fails.
 */
export function registerDoctor(program: Command, deps: CommandDeps): void {
  program
    .command("doctor")
    .description(
      "check the bundle, platform, keychain, SQLite, folder permissions, parse sandbox, OCR and model endpoint",
    )
    .option("--offline", "skip every check that would use the network")
    .option("--engagement <id>", `${ENGAGEMENT_HELP}: also show its model providers (unlocks it)`)
    .option(
      "--fix-permissions",
      "first narrow data folder paths other users can open to owner only",
    )
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", "print the report as JSON")
    .action(async (options) => {
      const engagementId = options.engagement;
      const run = {
        ...doctorDepsOf(deps),
        offline: options.offline === true,
        fixPermissions: options.fixPermissions === true,
        env: deps.env,
      };
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const diagnosed =
        engagementId === undefined
          ? ok(await diagnose(dataRoot, run, undefined))
          : await withEngagement(dataRoot, engagementId, deps, async (engagement) =>
              ok(await diagnose(dataRoot, run, engagement)),
            );
      if (!diagnosed.ok) {
        reportError(diagnosed.error, options);
        return;
      }
      const report = diagnosed.value;
      writeResult(ok(report), options, (value) =>
        renderDoctorText(value, shouldUseColor(process.env, process.stdout.isTTY === true)),
      );
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
