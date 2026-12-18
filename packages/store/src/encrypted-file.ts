import type { FileHandle } from "node:fs/promises";
import { err, ok, type Result } from "@aa/core";
import { decryptFileTo, encryptFile, type FileKey, type PlaintextSink } from "@aa/crypto";
import { writeAll, writeAtomically } from "#src/atomic-file.ts";
import { ioError } from "#src/io-error.ts";

export type { PlaintextSink };

const writeFailed = ioError("Writing an encrypted file failed");
const readFailed = ioError("Reading an encrypted file failed");

/** Writes every piece of the encrypted stream to `handle`; the first error ends it. */
async function writeStream(
  handle: FileHandle,
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
): Promise<Result<void>> {
  for await (const piece of encryptFile(key, source)) {
    if (!piece.ok) return piece;
    await writeAll(handle, piece.value);
  }
  return ok(undefined);
}

/**
 * Encrypts `source` into `path` (mode 0600) through `writeAtomically`: `path` never holds a
 * truncated file. Plaintext never reaches the disk.
 */
export function writeEncryptedFile(
  path: string,
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
): Promise<Result<void>> {
  return writeAtomically(path, (handle) => writeStream(handle, key, source), writeFailed);
}

/**
 * Decrypts `path` into `sink`. Returns ok only after the final chunk verified; a changed, cut or
 * foreign file is SECURITY_DECRYPT_FAILED; a missing or unreadable file, or a sink that throws,
 * is INTERNAL_IO.
 */
export async function readEncryptedFile(
  path: string,
  key: FileKey,
  sink: PlaintextSink,
): Promise<Result<void>> {
  try {
    return await decryptFileTo(key, Bun.file(path).stream(), sink);
  } catch (cause) {
    return err(readFailed(cause));
  }
}
