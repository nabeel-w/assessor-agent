import { type AaError, KeyStoreEntryName, type KeyStorePort, TERMINAL_UNSAFE_RUN } from "@aa/core";
import { probeSqlite, widePaths } from "@aa/store";
import type { DoctorCheck } from "#src/doctor/report.ts";

/** An entry no engagement uses; reading it shows whether the keychain answers, and writes nothing. */
const PROBE_ENTRY = KeyStoreEntryName.parse("doctor/probe");

/** Longest platform message shown for a keychain error. */
const CAUSE_CHARS = 200;

/**
 * The platform's own reason behind a keychain error, on one line, for the doctor report (#93):
 * " (reason)", or nothing when the error kept no message. The probe entry holds no secret, so the
 * platform's message names none.
 */
function causeOf(error: AaError): string {
  const cause = error.cause instanceof Error ? error.cause.message : "";
  const line = cause.replace(TERMINAL_UNSAFE_RUN, " ").trim().slice(0, CAUSE_CHARS);
  return line === "" ? "" : `: ${line}`;
}

/**
 * Reads one unused keychain entry. On macOS and Windows a keychain that does not answer fails the
 * check; on Linux it is the documented headless case, where each unlock asks for the passphrase.
 */
export async function checkKeychain(
  keyStore: KeyStorePort,
  platform: NodeJS.Platform,
): Promise<DoctorCheck> {
  const read = await keyStore.get(PROBE_ENTRY);
  if (read.ok) return { name: "keychain", status: "ok", detail: "OS keychain answered" };
  if (read.error.code !== "INTERNAL_KEYCHAIN_UNAVAILABLE") {
    return {
      name: "keychain",
      status: "failed",
      detail: `keychain read failed (${read.error.code})${causeOf(read.error)}`,
    };
  }
  return platform === "linux"
    ? {
        name: "keychain",
        status: "skipped",
        detail: `no Secret Service here${causeOf(read.error)}; each unlock asks for the passphrase`,
      }
    : {
        name: "keychain",
        status: "failed",
        detail: `the OS keychain did not answer${causeOf(read.error)}`,
      };
}

/** Checks this SQLite in memory: every setting the engagement database needs, STRICT and FTS5. */
export function checkSqlite(): DoctorCheck {
  const probed = probeSqlite();
  if (!probed.ok) return { name: "sqlite", status: "failed", detail: probed.error.message };
  const { version, fts5 } = probed.value;
  const index = fts5 ? "FTS5 search index" : "no FTS5: postings-table search index";
  return {
    name: "sqlite",
    status: "ok",
    detail: `SQLite ${version}, settings and STRICT ok, ${index}`,
  };
}

/**
 * Checks that nothing under the data root is open to other users (POSIX modes; Windows inherits
 * the ACL of the user's profile, so it is skipped there). The store narrows an engagement's own
 * files each time it opens them, but a wider folder or file found here is reported, not fixed.
 */
export async function checkPermissions(
  dataRoot: string,
  platform: NodeJS.Platform,
): Promise<DoctorCheck> {
  if (platform === "win32") {
    return { name: "permissions", status: "skipped", detail: "Windows: inherited profile ACL" };
  }
  const wide = await widePaths(dataRoot);
  if (!wide.ok) return { name: "permissions", status: "failed", detail: wide.error.message };
  if (wide.value === null) {
    return { name: "permissions", status: "ok", detail: "no data folder yet" };
  }
  const [first] = wide.value;
  if (first === undefined) {
    return { name: "permissions", status: "ok", detail: "data folder private to this user" };
  }
  return {
    name: "permissions",
    status: "failed",
    detail: `${wide.value.length} path(s) other users can open, first ${first}; run chmod -R go-rwx on the data root`,
  };
}
