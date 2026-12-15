import { homedir } from "node:os";
import { EXIT_CODE } from "@aa/core";
import type { Command } from "@commander-js/extra-typings";
import { detectLibc } from "#src/doctor/libc.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { computeDoctorReport, hasFailedCheck } from "#src/doctor/report.ts";
import { checkSandbox } from "#src/doctor/sandbox-check.ts";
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
    .description("check platform, keychain, SQLite, parse sandbox and model endpoint")
    .option("--offline", "skip every check that would use the network")
    .option("--json", "print the report as JSON")
    .action(async (options) => {
      const report = computeDoctorReport({
        version: VERSION,
        offline: options.offline === true,
        platform: process.platform,
        arch: process.arch,
        libc: detectLibc(process.platform),
        bunVersion: Bun.version,
        env: process.env,
        homedir: homedir(),
        sandbox: await checkSandbox({ command: selfParseWorkerCommand() }),
      });
      const out =
        options.json === true
          ? `${JSON.stringify(report, null, 2)}\n`
          : renderDoctorText(report, shouldUseColor(process.env, process.stdout.isTTY === true));
      process.stdout.write(out);
      if (hasFailedCheck(report)) process.exitCode = EXIT_CODE.internal;
    });
}
