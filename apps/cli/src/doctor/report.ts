import type { ModelConfigReport } from "@aa/core";
import { type DataRoot, type Env, resolveDataRoot } from "#src/data-root.ts";
import type { Libc } from "#src/doctor/libc.ts";

export type CheckStatus = "ok" | "failed" | "not_checked" | "skipped";

export interface DoctorCheck {
  name: "bundle" | "keychain" | "sqlite" | "sandbox" | "ocr" | "endpoint";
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
  /** Result of the parse sandbox check, which has to run a process and so is done by the caller. */
  sandbox: DoctorCheck;
  /** Result of the OCR self-test, run through the parse sandbox by the caller too. */
  ocr: DoctorCheck;
  /** Result of checking the running binary against its offline bundle, which reads files. */
  bundle: DoctorCheck;
}

const PENDING = "not yet checked (P6-T4)";

/**
 * Pure doctor report. Keychain, SQLite and endpoint checks arrive with P6-T4; until then they are
 * reported as not checked. With `offline` the endpoint check is skipped, so no network is touched.
 * The bundle, parse sandbox and OCR checks are run by the caller and passed in.
 */
export function computeDoctorReport(input: DoctorInput): DoctorReport {
  return {
    version: input.version,
    offline: input.offline,
    platform: { os: input.platform, arch: input.arch, libc: input.libc },
    bun: input.bunVersion,
    dataRoot: resolveDataRoot(input),
    checks: [
      input.bundle,
      { name: "keychain", status: "not_checked", detail: PENDING },
      { name: "sqlite", status: "not_checked", detail: PENDING },
      input.sandbox,
      input.ocr,
      input.offline
        ? { name: "endpoint", status: "skipped", detail: "skipped (--offline)" }
        : { name: "endpoint", status: "not_checked", detail: PENDING },
    ],
  };
}

/** True if any check failed; `aa doctor` then exits with the internal-error code. */
export const hasFailedCheck = (report: DoctorReport): boolean =>
  report.checks.some((check) => check.status === "failed");
