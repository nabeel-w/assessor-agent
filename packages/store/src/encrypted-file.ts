import type { FileHandle } from "node:fs/promises";
import { err, ok, type Result } from "@aa/core";
import { decryptFile, encryptFile, type FileKey, zeroise } from "@aa/crypto";
import { writeAll, writeAtomically } from "#src/atomic-file.ts";
import { ioError } from "#src/io-error.ts";

/**
 * Receives a file's plaintext one verified chunk at a time. The chunk is zeroised when the sink
 * returns, so copy what must be kept. Do not commit, index or show what the sink received unless
 * the read returned ok: only then is the file known to be complete (issue #91).
 */
export type PlaintextSink = (chunk: Uint8Array<ArrayBuffer>) => void | Promise<void>;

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
    for await (const piece of decryptFile(key, Bun.file(path).stream())) {
      if (!piece.ok) return piece;
      try {
        await sink(piece.value);
      } finally {
        zeroise(piece.value);
      }
    }
    return ok(undefined);
  } catch (cause) {
    return err(readFailed(cause));
  }
}
