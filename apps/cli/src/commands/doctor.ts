import { EXIT_CODE, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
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
 * `aa doctor [--offline] [--engagement <id>] [--json]`: reports platform facts; never touches the
 * network. With `--engagement` it unlocks that engagement and shows its active model providers,
 * never a key. Exits with the internal-error code when a check fails.
 */
export function registerDoctor(program: Command, deps: CommandDeps): void {
  program
    .command("doctor")
    .description(
      "check the offline bundle, platform, keychain, SQLite, parse sandbox, OCR and model endpoint",
    )
    .option("--offline", "skip every check that would use the network")
    .option("--engagement <id>", `${ENGAGEMENT_HELP}: also show its model providers (unlocks it)`)
    .option("--data-dir <path>", DATA_DIR_HELP)
    .option("--json", "print the report as JSON")
    .action(async (options) => {
      const engagementId = options.engagement;
      const model =
        engagementId === undefined
          ? ok(undefined)
          : await withEngagement(
              dataRootFrom(options.dataDir, deps.env),
              engagementId,
              deps,
              async (opened) => ok(configReport(opened)),
            );
      if (!model.ok) {
        reportError(model.error, options);
        return;
      }
      const report = await runDoctor(options.offline === true);
      if (model.value !== undefined) report.model = model.value;
      writeResult(ok(report), options, (value) =>
        renderDoctorText(value, shouldUseColor(process.env, process.stdout.isTTY === true)),
      );
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
