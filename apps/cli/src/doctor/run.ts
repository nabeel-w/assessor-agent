import { homedir } from "node:os";
import { bundledAssets } from "@aa/assets";
import type { KeyStorePort } from "@aa/core";
import { checkRunningBundle } from "#src/doctor/bundle-check.ts";
import { ENDPOINT_NEEDS_ENGAGEMENT, ENDPOINT_OFFLINE } from "#src/doctor/endpoint-check.ts";
import { checkKeychain, checkPermissions, checkSqlite } from "#src/doctor/host-checks.ts";
import { detectLibc } from "#src/doctor/libc.ts";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { computeDoctorReport, type DoctorCheck, type DoctorReport } from "#src/doctor/report.ts";
import { checkSandbox } from "#src/doctor/sandbox-check.ts";
import { VERSION } from "#src/version.ts";
import { selfParseWorkerCommand } from "#src/wiring.ts";

export interface DoctorRun {
  /** Skip every check that would use the network. */
  readonly offline: boolean;
  readonly keyStore: KeyStorePort;
  /** The data root whose permissions are checked. */
  readonly dataRoot: string;
  /** The engagement's endpoint check, when `--engagement` was given and the run is online. */
  readonly endpoint?: DoctorCheck;
}

/**
 * Runs every doctor check on this host: the offline bundle, the keychain, SQLite, the data
 * folder's permissions, the parse sandbox and the OCR self-test, then the pure report. With
 * `offline` no check touches the network.
 */
export async function runDoctor(run: DoctorRun): Promise<DoctorReport> {
  const command = selfParseWorkerCommand();
  const { platform } = process;
  return computeDoctorReport({
    version: VERSION,
    offline: run.offline,
    platform,
    arch: process.arch,
    libc: detectLibc(platform),
    bunVersion: Bun.version,
    env: process.env,
    homedir: homedir(),
    keychain: await checkKeychain(run.keyStore, platform),
    sqlite: checkSqlite(),
    permissions: await checkPermissions(run.dataRoot, platform),
    endpoint: run.offline ? ENDPOINT_OFFLINE : (run.endpoint ?? ENDPOINT_NEEDS_ENGAGEMENT),
    sandbox: await checkSandbox({ command }),
    ocr: await checkOcr({ command, assets: bundledAssets }),
    bundle: await checkRunningBundle(),
  });
}
