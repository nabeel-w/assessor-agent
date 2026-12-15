import { homedir } from "node:os";
import type { Command } from "@commander-js/extra-typings";
import { detectLibc } from "#src/doctor/libc.ts";
import { renderDoctorText } from "#src/doctor/render.ts";
import { computeDoctorReport } from "#src/doctor/report.ts";
import { shouldUseColor } from "#src/terminal.ts";
import { VERSION } from "#src/version.ts";

/** `aa doctor [--offline] [--json]`: reports platform facts; never touches the network. */
export function registerDoctor(program: Command): void {
  program
    .command("doctor")
    .description("check platform, keychain, SQLite and model endpoint")
    .option("--offline", "skip every check that would use the network")
    .option("--json", "print the report as JSON")
    .action((options) => {
      const report = computeDoctorReport({
        version: VERSION,
        offline: options.offline === true,
        platform: process.platform,
        arch: process.arch,
        libc: detectLibc(process.platform),
        bunVersion: Bun.version,
        env: process.env,
        homedir: homedir(),
      });
      const out =
        options.json === true
          ? `${JSON.stringify(report, null, 2)}\n`
          : renderDoctorText(report, shouldUseColor(process.env, process.stdout.isTTY === true));
      process.stdout.write(out);
    });
}
