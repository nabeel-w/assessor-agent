import { type DataRoot, type Env, resolveDataRoot } from "#src/data-root.ts";
import type { Libc } from "#src/doctor/libc.ts";

export type CheckStatus = "ok" | "not_checked" | "skipped";

export interface DoctorCheck {
  name: "keychain" | "sqlite" | "endpoint";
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
}

const PENDING = "not yet checked (P6-T4)";

/**
 * Pure doctor report. Keychain, SQLite and endpoint checks arrive with P6-T4; until then they are
 * reported as not checked. With `offline` the endpoint check is skipped, so no network is touched.
 */
export function computeDoctorReport(input: DoctorInput): DoctorReport {
  return {
    version: input.version,
    offline: input.offline,
    platform: { os: input.platform, arch: input.arch, libc: input.libc },
    bun: input.bunVersion,
    dataRoot: resolveDataRoot(input),
    checks: [
      { name: "keychain", status: "not_checked", detail: PENDING },
      { name: "sqlite", status: "not_checked", detail: PENDING },
      input.offline
        ? { name: "endpoint", status: "skipped", detail: "skipped (--offline)" }
        : { name: "endpoint", status: "not_checked", detail: PENDING },
    ],
  };
}
