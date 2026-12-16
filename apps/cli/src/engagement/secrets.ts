import { lstat } from "node:fs/promises";
import { aaError, err, fromPromise, ok, type Result } from "@aa/core";
import { MIN_PASSPHRASE_LENGTH } from "@aa/crypto";
import type { Env } from "#src/data-root.ts";
import type { Prompter } from "#src/prompt/prompter.ts";

/** What reading a secret needs from outside: the environment, the prompter and a warning sink. */
export interface SecretDeps {
  readonly env: Env;
  readonly prompter: Prompter;
  readonly warn: (line: string) => void;
}

/** Far above any passphrase: a larger file is not a passphrase file. */
const MAX_PASSPHRASE_FILE_BYTES = 4096;

const readFailed = (cause: unknown) =>
  aaError("USER_NOT_FOUND", "AA_PASSPHRASE_FILE cannot be read", cause);
const NOT_A_FILE = aaError("USER_INVALID_ARGUMENT", "AA_PASSPHRASE_FILE is not a regular file");
const TOO_LARGE = aaError("USER_INVALID_ARGUMENT", "AA_PASSPHRASE_FILE is not a passphrase file");
const NOT_PRIVATE = aaError(
  "SECURITY_REFUSED",
  "AA_PASSPHRASE_FILE must be readable by its owner only (mode 0600)",
);
const EMPTY = aaError("USER_INVALID_ARGUMENT", "The passphrase is empty");
const MISMATCH = aaError("USER_INVALID_ARGUMENT", "The two passphrases do not match");

export const PASSPHRASE_FILE_WARNING =
  "aa: warning: reading the passphrase from AA_PASSPHRASE_FILE; keep that file private and remove it when you are done\n";

/** Group and other permission bits; any of them makes the file readable by someone else. */
const SHARED_BITS = 0o077;

/**
 * The passphrase from `AA_PASSPHRASE_FILE` (BUILD-SPEC, Key hierarchy: the headless fallback): a
 * regular file of at most 4 KiB, private to its owner on POSIX (Windows has no mode bits; its
 * ACL is the user's to set), with one trailing line break removed.
 */
async function readPassphraseFile(path: string): Promise<Result<string>> {
  const stat = await fromPromise(lstat(path), readFailed);
  if (!stat.ok) return stat;
  if (!stat.value.isFile()) return err(NOT_A_FILE);
  if (stat.value.size > MAX_PASSPHRASE_FILE_BYTES) return err(TOO_LARGE);
  if (process.platform !== "win32" && (stat.value.mode & SHARED_BITS) !== 0) {
    return err(NOT_PRIVATE);
  }
  const text = await fromPromise(Bun.file(path).text(), readFailed);
  if (!text.ok) return text;
  const passphrase = text.value.replace(/\r?\n$/, "");
  return passphrase === "" ? err(EMPTY) : ok(passphrase);
}

/**
 * The passphrase: from `AA_PASSPHRASE_FILE` when it is set (with a warning on stderr), else asked
 * at the terminal. A new passphrase (`aa init`) is asked twice and must be at least
 * MIN_PASSPHRASE_LENGTH characters; the key hierarchy checks the length again.
 */
export async function readPassphrase(
  deps: SecretDeps,
  purpose: "new" | "unlock",
): Promise<Result<string>> {
  const file = deps.env.AA_PASSPHRASE_FILE;
  if (file !== undefined && file !== "") {
    deps.warn(PASSPHRASE_FILE_WARNING);
    return readPassphraseFile(file);
  }
  if (purpose === "unlock") return deps.prompter.password({ message: "Passphrase" });
  const first = await deps.prompter.password({
    message: `New passphrase (at least ${MIN_PASSPHRASE_LENGTH} characters)`,
  });
  if (!first.ok) return first;
  const again = await deps.prompter.password({ message: "The same passphrase again" });
  if (!again.ok) return again;
  return again.value === first.value ? first : err(MISMATCH);
}

/** The recovery code, asked at the terminal (masked); it is never read from a file or a flag. */
export const readRecoveryCode = (deps: SecretDeps): Promise<Result<string>> =>
  deps.prompter.password({ message: "Recovery code" });
