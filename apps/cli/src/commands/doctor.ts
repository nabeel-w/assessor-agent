import { homedir } from "node:os";
import { bundledAssets } from "@aa/assets";
import { EXIT_CODE, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { DATA_DIR_HELP, dataRootFrom } from "#src/data-root.ts";
import { checkRunningBundle } from "#src/doctor/bundle-check.ts";
import { detectLibc } from "#src/doctor/libc.ts";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { computeDoctorReport, hasFailedCheck } from "#src/doctor/report.ts";
import { checkSandbox } from "#src/doctor/sandbox-check.ts";
import { withEngagement } from "#src/engagement/session.ts";
import { configReport } from "#src/model/config.ts";
import { ENGAGEMENT_HELP } from "#src/options.ts";
import { reportError, writeResult } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { shouldUseColor } from "#src/terminal.ts";
import { VERSION } from "#src/version.ts";
import { selfParseWorkerCommand } from "#src/wiring.ts";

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
      const command = selfParseWorkerCommand();
      const report = computeDoctorReport({
        version: VERSION,
        offline: options.offline === true,
        platform: process.platform,
        arch: process.arch,
        libc: detectLibc(process.platform),
        bunVersion: Bun.version,
        env: process.env,
        homedir: homedir(),
        sandbox: await checkSandbox({ command }),
        ocr: await checkOcr({ command, assets: bundledAssets }),
        bundle: await checkRunningBundle(),
      });
      if (model.value !== undefined) report.model = model.value;
      writeResult(ok(report), options, (value) =>
        renderDoctorText(value, shouldUseColor(process.env, process.stdout.isTTY === true)),
      );
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
