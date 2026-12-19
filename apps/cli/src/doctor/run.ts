import { homedir } from "node:os";
import { bundledAssets } from "@aa/assets";
import { checkRunningBundle } from "#src/doctor/bundle-check.ts";
import { ENDPOINT_NEEDS_ENGAGEMENT, ENDPOINT_OFFLINE } from "#src/doctor/endpoint-check.ts";
import { checkKeychain, checkPermissions, checkSqlite } from "#src/doctor/host-checks.ts";
import { detectLibc } from "#src/doctor/libc.ts";
import { checkOcr } from "#src/doctor/ocr-check.ts";
import { computeDoctorReport, type DoctorCheck, type DoctorReport } from "#src/doctor/report.ts";
import type { ProgramDeps } from "#src/program.ts";
import { STARTUP_EXEC_PATH } from "#src/startup-exec-path.ts";
import { VERSION } from "#src/version.ts";

/**
 * What the doctor takes from the program's dependencies: the keychain, the parse worker's
 * command (for the sandbox and OCR checks) and the sandbox check, which tests swap.
 */
export type DoctorDeps = Pick<ProgramDeps, "keyStore" | "parseCommand" | "sandboxCheck">;

/** The doctor's dependencies out of all the program's, for a command or a TUI action. */
export const doctorDepsOf = (deps: ProgramDeps): DoctorDeps => ({
  keyStore: deps.keyStore,
  parseCommand: deps.parseCommand,
  sandboxCheck: deps.sandboxCheck,
});

export interface DoctorRun extends DoctorDeps {
  /** Skip every check that would use the network. */
  readonly offline: boolean;
  /** The data root whose permissions are checked. */
  readonly dataRoot: string;
  /** Narrow the data root's wide paths before checking them (`--fix-permissions`, #161). */
  readonly fixPermissions?: boolean;
  /** The engagement's endpoint check, when `--engagement` was given and the run is online. */
  readonly endpoint?: DoctorCheck;
}

/**
 * Runs every doctor check on this host: the offline bundle, the keychain, SQLite, the data
 * folder's permissions, the parse sandbox and the OCR self-test, then the pure report. With
 * `offline` no check touches the network.
 */
export async function runDoctor(run: DoctorRun): Promise<DoctorReport> {
  const command = run.parseCommand;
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
    permissions: await checkPermissions(run.dataRoot, platform, run.fixPermissions === true),
    endpoint: run.offline ? ENDPOINT_OFFLINE : (run.endpoint ?? ENDPOINT_NEEDS_ENGAGEMENT),
    sandbox: await run.sandboxCheck(command),
    ocr: await checkOcr({ command, assets: bundledAssets }),
    bundle: await checkRunningBundle(STARTUP_EXEC_PATH),
  });
}
