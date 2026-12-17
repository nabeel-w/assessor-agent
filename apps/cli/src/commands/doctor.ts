import { EXIT_CODE, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { checkEndpoint } from "#src/doctor/endpoint-check.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { hasFailedCheck } from "#src/doctor/report.ts";
import { runDoctor } from "#src/doctor/run.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { configReport } from "#src/model/config.ts";
import { ENGAGEMENT_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { shouldUseColor } from "#src/terminal.ts";

/**
 * `aa doctor [--offline] [--engagement <id>] [--json]` (P6-T4): reports platform facts and checks
 * the bundle, keychain, SQLite, data folder permissions, parse sandbox and OCR. With
 * `--engagement` it unlocks that engagement, shows its active model providers (never a key) and,
 * unless `--offline`, probes its model endpoint (reachable, TLS certificate valid); that probe is
 * the only network use. Exits with the internal-error code when a check fails.
 */
export function registerDoctor(program: Command, deps: CommandDeps): void {
  program
    .command("doctor")
    .description(
      "check the bundle, platform, keychain, SQLite, folder permissions, parse sandbox, OCR and model endpoint",
    )
    .option("--offline", "skip every check that would use the network")
    .option("--engagement <id>", `${ENGAGEMENT_HELP}: also show its model providers (unlocks it)`)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", "print the report as JSON")
    .action(async (options) => {
      const engagementId = options.engagement;
      const offline = options.offline === true;
      const dataRoot = dataRootFrom(options.dataDir, deps.env);
      const opened =
        engagementId === undefined
          ? ok(undefined)
          : await withEngagement(dataRoot, engagementId, deps, async (engagement) =>
              ok({
                model: configReport(engagement),
                endpoint: offline ? undefined : await checkEndpoint(engagement, deps.env),
              }),
            );
      if (!opened.ok) {
        reportError(opened.error, options);
        return;
      }
      const endpoint = opened.value?.endpoint;
      const report = await runDoctor({
        offline,
        keyStore: deps.keyStore,
        dataRoot,
        ...(endpoint !== undefined && { endpoint }),
      });
      if (opened.value !== undefined) report.model = opened.value.model;
      writeResult(ok(report), options, (value) =>
        renderDoctorText(value, shouldUseColor(process.env, process.stdout.isTTY === true)),
      );
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
