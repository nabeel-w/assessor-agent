import { homedir } from "node:os";
import { bundledAssets } from "@aa/assets";
import { checkRunningBundle } from "#src/doctor/bundle-check.ts";
import { detectLibc } from "#src/doctor/libc.ts";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { computeDoctorReport, type DoctorReport } from "#src/doctor/report.ts";
import { checkSandbox } from "#src/doctor/sandbox-check.ts";
import { VERSION } from "#src/version.ts";
import { selfParseWorkerCommand } from "#src/wiring.ts";

/**
 * Runs every doctor check on this host: the offline bundle, the parse sandbox and the OCR
 * self-test, then the pure report. With `offline` no check touches the network.
 */
export async function runDoctor(offline: boolean): Promise<DoctorReport> {
  const command = selfParseWorkerCommand();
  return computeDoctorReport({
    version: VERSION,
    offline,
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
}
