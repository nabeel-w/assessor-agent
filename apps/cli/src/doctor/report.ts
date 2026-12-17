import type { CheckStatus, DoctorCheckName, Libc, ModelConfigReport } from "@aa/core";
import { type DataRoot, type Env, resolveDataRoot } from "#src/data-root.ts";

export interface DoctorCheck {
  name: DoctorCheckName;
  status: CheckStatus;
  detail: string;
}

export interface DoctorReport {
  version: string;
  offline: boolean;
  platform: { os: NodeJS.Platform; arch: string; libc: Libc };
  bun: string;
  dataRoot: DataRoot;
  checks: DoctorCheck[];
  /** With `--engagement`: the models in force, never a key (Amendment A1, A1-T4). */
  model?: ModelConfigReport;
}

export interface DoctorInput {
  version: string;
  offline: boolean;
  platform: NodeJS.Platform;
  arch: string;
  libc: Libc;
  bunVersion: string;
  env: Env;
  homedir: string;
  /** The checks that touch the host (keychain, SQLite, the data folder, the model endpoint), the
   * parse sandbox and OCR (which run a process) and the bundle (which reads files) are run by the
   * caller; the report only puts them in order. */
  keychain: DoctorCheck;
  sqlite: DoctorCheck;
  permissions: DoctorCheck;
  endpoint: DoctorCheck;
  sandbox: DoctorCheck;
  ocr: DoctorCheck;
  bundle: DoctorCheck;
}

/** Pure doctor report: the platform facts, the data root and every check in `DoctorCheckName` order. */
export function computeDoctorReport(input: DoctorInput): DoctorReport {
  return {
    version: input.version,
    offline: input.offline,
    platform: { os: input.platform, arch: input.arch, libc: input.libc },
    bun: input.bunVersion,
    dataRoot: resolveDataRoot(input),
    checks: [
      input.bundle,
      input.keychain,
      input.sqlite,
      input.permissions,
      input.sandbox,
      input.ocr,
      input.endpoint,
    ],
  };
}

/** True if any check failed; `aa doctor` then exits with the internal-error code. */
export const hasFailedCheck = (report: DoctorReport): boolean =>
  report.checks.some((check) => check.status === "failed");
