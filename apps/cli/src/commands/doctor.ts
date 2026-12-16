import { EXIT_CODE, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { renderDoctorText } from "#src/doctor/render.ts";
import { hasFailedCheck } from "#src/doctor/report.ts";
import { runDoctor } from "#src/doctor/run.ts";
import { writeResult } from "#src/output.ts";
import { shouldUseColor } from "#src/terminal.ts";

/**
 * `aa doctor [--offline] [--json]`: reports platform facts; never touches the network.
 * Exits with the internal-error code when a check fails.
 */
export function registerDoctor(program: Command): void {
  program
    .command("doctor")
    .description(
      "check the offline bundle, platform, keychain, SQLite, parse sandbox, OCR and model endpoint",
    )
    .option("--offline", "skip every check that would use the network")
    .option("--json", "print the report as JSON")
    .action(async (options) => {
      const report = await runDoctor(options.offline === true);
      writeResult(ok(report), options, (value) =>
        renderDoctorText(value, shouldUseColor(process.env, process.stdout.isTTY === true)),
      );
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
