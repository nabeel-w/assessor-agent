import { type AaError, type BlobId, err, ok, type Result } from "@aa/core";
import { sha256, sha256Of } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";

/**
 * Reading the assessor's original files (FR-10: keep originals read-only and untouched): they are
 * only ever opened for reading, and every byte read is hashed, so the stored SHA-256 is of the
 * bytes that were copied and parsed.
 */

/** Why an original could not be taken: not readable, or not the same bytes on a second read. */
export type ReadFailure = "unreadable" | "changed_while_reading";

/** A whole file in memory and its SHA-256, for a file small enough to parse. */
export interface ReadFile {
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

export async function readWhole(path: string): Promise<Result<ReadFile, ReadFailure>> {
  try {
    const bytes = await Bun.file(path).bytes();
    return ok({ bytes, sha256: sha256Of(bytes).toHex() });
  } catch {
    return err("unreadable");
  }
}

/** The SHA-256 of a file read as a stream, for a file too large to hold. */
export async function hashStream(path: string): Promise<Result<string, ReadFailure>> {
  try {
    const hasher = sha256();
    for await (const piece of Bun.file(path).stream()) hasher.update(piece);
    return ok(hasher.digest().toHex());
  } catch {
    return err("unreadable");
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
 * Streams the file at `path` into the encrypted copy `blobId`, hashing it again on the way. The
 * copy is removed unless the bytes copied hash to `expected` (the file changed since it was
 * hashed) and the copy was written.
 */
export async function copyStream(
  store: EngagementStore,
  blobId: BlobId,
  path: string,
  expected: string,
): Promise<CopyOutcome> {
  const hasher = sha256();
  let unreadable = false;
  let sizeBytes = 0;
  const source = async function* () {
    try {
      for await (const piece of Bun.file(path).stream()) {
        hasher.update(piece);
        sizeBytes += piece.byteLength;
        yield piece;
      }
    } catch (cause) {
      unreadable = true;
      throw cause;
    }
  };
  const written = await store.writeEvidence(blobId, source());
  if (unreadable) return { kind: "source_failed", reason: "unreadable" };
  if (!written.ok) return { kind: "store_failed", error: written.error };
  if (hasher.digest().toHex() === expected) return { kind: "copied", sizeBytes };
  const removed = await store.removeEvidence(blobId);
  return removed.ok
    ? { kind: "source_failed", reason: "changed_while_reading" }
    : { kind: "store_failed", error: removed.error };
}
