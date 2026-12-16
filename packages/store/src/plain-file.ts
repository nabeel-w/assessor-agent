import { lstat, open, rm } from "node:fs/promises";
import { type AaError, aaError, err, fromPromise, ok, type Result } from "@aa/core";
import { writeAll, writeBytesAtomically } from "#src/atomic-file.ts";
import { ioError } from "#src/io-error.ts";

/**
 * The few files the store keeps in clear, each holding only items on the spec's plaintext list:
 * `engagement.toml`, `audit/seal.json` and the destruction records kept after `aa destroy`.
 * Each is a few kilobytes at most, so a larger file is not one we wrote.
 */

/** The text of a plaintext file, or null when there is none; `tooLarge` past `maxBytes`. */
export async function readPlainFile(
  path: string,
  maxBytes: number,
  tooLarge: AaError,
  failed: (cause: unknown) => AaError,
): Promise<Result<string | null>> {
  const file = Bun.file(path);
  const exists = await fromPromise(file.exists(), failed);
  if (!exists.ok || !exists.value) return exists.ok ? ok(null) : exists;
  if (file.size > maxBytes) return err(tooLarge);
  return fromPromise(file.text(), failed);
}

/** Replaces a plaintext file atomically (mode 0600), so it is never seen half written. */
export const writePlainFile = (
  path: string,
  text: string,
  failed: (cause: unknown) => AaError,
): Promise<Result<void>> => writeBytesAtomically(path, new TextEncoder().encode(text), failed);

const shredFailed = ioError("Overwriting and removing a file failed");
const NOT_A_FILE = aaError("INTERNAL_IO", "Only a regular file can be overwritten and removed");

const isMissing = (cause: unknown): boolean =>
  (cause as { code?: unknown } | null)?.code === "ENOENT";

/** Zeros over the whole of a regular file, synced; false when there is no file. */
async function overwrite(path: string): Promise<boolean> {
  const stat = await lstat(path).catch((cause: unknown) => {
    if (isMissing(cause)) return null;
    throw cause;
  });
  if (stat === null) return false;
  if (!stat.isFile()) throw NOT_A_FILE;
  const handle = await open(path, "r+");
  try {
    await writeAll(handle, new Uint8Array(stat.size));
    await handle.sync();
  } finally {
    await handle.close();
  }
  return true;
}

/**
 * Overwrites a file with zeros, syncs it and removes it; a missing file is ok. Best effort beyond
 * the unlink: on SSDs and copy-on-write or journalling file systems the old blocks may survive,
 * and nothing here reaches a backup, snapshot or sync copy. For `engagement.toml`, whose wraps
 * open the data key with the passphrase or the recovery code, such a remnant still opens any
 * surviving copy of the engagement's encrypted files: the erase is cryptographic only on this
 * device. A symlink or anything else that is not a regular file is refused, not followed.
 */
export function shredFile(path: string): Promise<Result<void>> {
  return fromPromise(
    (async () => {
      if (await overwrite(path)) await rm(path);
    })(),
    (cause) => (cause === NOT_A_FILE ? NOT_A_FILE : shredFailed(cause)),
  );
}
