import { homedir } from "node:os";
import { bundledAssets } from "@aa/assets";
import { EXIT_CODE, ok } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { checkRunningBundle } from "#src/doctor/bundle-check.ts";
import { detectLibc } from "#src/doctor/libc.ts";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { computeDoctorReport, hasFailedCheck } from "#src/doctor/report.ts";
import { checkSandbox } from "#src/doctor/sandbox-check.ts";
import { writeResult } from "#src/output.ts";
import { shouldUseColor } from "#src/terminal.ts";
import { VERSION } from "#src/version.ts";
import { selfParseWorkerCommand } from "#src/wiring.ts";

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
      writeResult(ok(report), options, (value) =>
        renderDoctorText(value, shouldUseColor(process.env, process.stdout.isTTY === true)),
      );
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
