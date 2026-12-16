import { type BigIntStats, constants } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { type AaError, type BlobId, err, MiB, ok, type Result } from "@aa/core";
import { sha256, sha256Of } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";
import { reachedThrough } from "#src/folders.ts";
import type { FoundFile } from "#src/walk.ts";

/**
 * Reading the assessor's original files (FR-10: keep originals read-only and untouched). Each is
 * opened once, for reading only, without following a link and without waiting on a pipe, and
 * only if it is still the regular file the walk found (its device and inode), reached through the
 * same folders (folders.ts); every byte hashed, copied and parsed is read through that one handle,
 * so the stored SHA-256 is of the bytes that were copied and parsed, and nothing swapped in during
 * or after the walk (a link out of the folder, a pipe, a folder replaced by a link) can be read in
 * its place.
 */

/**
 * Why an original could not be taken: not readable; not a regular file any more (a link, a pipe,
 * a device); or not the file the walk found, or not the same bytes or size while it was read.
 */
export type ReadFailure = "unreadable" | "not_regular" | "changed_while_reading";

/** An original opened for reading, and its size when it was opened. */
export interface Original {
  readonly handle: FileHandle;
  readonly sizeBytes: number;
}

/**
 * Read-only, and never following a link in the last part of the path (ELOOP) nor waiting for a
 * writer on a pipe. Where a platform has no such flag (Windows), the identity check below still
 * refuses a link or anything else swapped in, as its device and inode are another file's.
 */
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

/** How much of a large original is read at a time. */
const PIECE_BYTES = MiB;

const codeOf = (cause: unknown) => (cause as { code?: unknown } | null)?.code;

/**
 * Opens `file` for reading if it is still the regular file the walk found, reached through the
 * folders the walk listed (exactly, by its handle's own path, when `exact`). A link, pipe or
 * device in its place is `not_regular`; another file (a replaced file, or one reached through a
 * folder replaced by a link) is `changed_while_reading`. The caller closes the handle.
 */
export async function openOriginal(
  file: FoundFile,
  exact: boolean,
): Promise<Result<Original, ReadFailure>> {
  if (file.identity === null) return err("unreadable");
  let handle: FileHandle;
  try {
    handle = await open(file.absolutePath, OPEN_FLAGS);
  } catch (cause) {
    return err(codeOf(cause) === "ELOOP" ? "not_regular" : "unreadable");
  }
  const refuse = async (reason: ReadFailure) => {
    await handle.close().catch(() => undefined);
    return err(reason);
  };
  let info: BigIntStats;
  try {
    info = await handle.stat({ bigint: true });
  } catch {
    return refuse("unreadable");
  }
  if (!info.isFile()) return refuse("not_regular");
  if (info.dev !== file.identity.dev || info.ino !== file.identity.ino) {
    return refuse("changed_while_reading");
  }
  if (!(await reachedThrough(handle, file.absolutePath, file.folders, exact))) {
    return refuse("changed_while_reading");
  }
  return ok({ handle, sizeBytes: Number(info.size) });
}

/** A whole file in memory and its SHA-256, for a file small enough to parse. */
export interface ReadFile {
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

/**
 * Reads `original` whole, never more than its size when opened plus one byte: a file larger than
 * `limit`, or one that grew while it was read, is `changed_while_reading` (the walk measured it
 * small enough to parse; the next run measures it again).
 */
export async function readWhole(
  original: Original,
  limit: number,
): Promise<Result<ReadFile, ReadFailure>> {
  if (original.sizeBytes > limit) return err("changed_while_reading");
  const buffer = new Uint8Array(original.sizeBytes + 1);
  let filled = 0;
  try {
    while (filled < buffer.byteLength) {
      const left = buffer.byteLength - filled;
      const { bytesRead } = await original.handle.read(buffer, filled, left, filled);
      if (bytesRead === 0) break;
      filled += bytesRead;
    }
  } catch {
    return err("unreadable");
  }
  if (filled > original.sizeBytes) return err("changed_while_reading");
  const bytes = buffer.subarray(0, filled);
  return ok({ bytes, sha256: sha256Of(bytes).toHex() });
}

/** Thrown by `piecesOf` when the file holds more than its size when opened. */
class Grew extends Error {}

/**
 * `original` from its first byte to its end, a piece at a time, each piece a new array; never
 * more than its size when opened plus one byte, so a file that keeps growing is not read on and
 * on: that byte throws `Grew`.
 */
async function* piecesOf(original: Original): AsyncGenerator<Uint8Array> {
  const end = original.sizeBytes + 1;
  for (let position = 0; position < end; ) {
    const want = Math.min(PIECE_BYTES, end - position);
    const piece = new Uint8Array(want);
    const { bytesRead } = await original.handle.read(piece, 0, want, position);
    if (bytesRead === 0) return;
    position += bytesRead;
    if (position > original.sizeBytes) throw new Grew();
    yield piece.subarray(0, bytesRead);
  }
}

const sourceFailure = (cause: unknown): ReadFailure =>
  cause instanceof Grew ? "changed_while_reading" : "unreadable";

/** The SHA-256 of a file read as a stream, for a file too large to hold. */
export async function hashStream(original: Original): Promise<Result<string, ReadFailure>> {
  try {
    const hasher = sha256();
    for await (const piece of piecesOf(original)) hasher.update(piece);
    return ok(hasher.digest().toHex());
  } catch (cause) {
    return err(sourceFailure(cause));
  }
}

/** `bytes` as a source for `writeEvidence`, which copies what it reads and leaves `bytes` as it is. */
export async function* sourceOf(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
  yield bytes;
}

/** What copying a large file did: copied, a store failure, or a failure of the original. */
export type CopyOutcome =
  | { readonly kind: "copied"; readonly sizeBytes: number }
  | { readonly kind: "store_failed"; readonly error: AaError }
  | { readonly kind: "source_failed"; readonly reason: ReadFailure };

/**
 * Streams `original` into the encrypted copy `blobId`, hashing it again on the way. The copy is
 * removed unless the bytes copied hash to `expected` (the file changed since it was hashed) and
 * the copy was written.
 */
export async function copyStream(
  store: EngagementStore,
  blobId: BlobId,
  original: Original,
  expected: string,
): Promise<CopyOutcome> {
  const hasher = sha256();
  let failure: ReadFailure | undefined;
  let sizeBytes = 0;
  const source = async function* () {
    try {
      for await (const piece of piecesOf(original)) {
        hasher.update(piece);
        sizeBytes += piece.byteLength;
        yield piece;
      }
    } catch (cause) {
      failure = sourceFailure(cause);
      throw cause;
    }
  };
  const written = await store.writeEvidence(blobId, source());
  if (failure !== undefined) return { kind: "source_failed", reason: failure };
  if (!written.ok) return { kind: "store_failed", error: written.error };
  if (hasher.digest().toHex() === expected) return { kind: "copied", sizeBytes };
  const removed = await store.removeEvidence(blobId);
  return removed.ok
    ? { kind: "source_failed", reason: "changed_while_reading" }
    : { kind: "store_failed", error: removed.error };
}
