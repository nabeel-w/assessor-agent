import { type FileHandle, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { err, ok, type Result } from "@aa/core";
import { decryptFile, encryptFile, type FileKey, zeroise } from "@aa/crypto";
import { ioError } from "#src/io-error.ts";
import { FILE_MODE } from "#src/layout.ts";

/**
 * Receives a file's plaintext one verified chunk at a time. The chunk is zeroised when the sink
 * returns, so copy what must be kept. Do not commit, index or show what the sink received unless
 * the read returned ok: only then is the file known to be complete (issue #91).
 */
export type PlaintextSink = (chunk: Uint8Array<ArrayBuffer>) => void | Promise<void>;

const writeFailed = ioError("Writing an encrypted file failed");
const readFailed = ioError("Reading an encrypted file failed");

async function writeAll(handle: FileHandle, bytes: Uint8Array): Promise<void> {
  for (let offset = 0; offset < bytes.byteLength; ) {
    offset += (await handle.write(bytes, offset)).bytesWritten;
  }
}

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

/** Errors that only say a folder cannot be opened or synced on this platform or file system. */
const NO_FOLDER_SYNC = new Set(["EISDIR", "EINVAL", "ENOTSUP", "EPERM", "EACCES", "EBADF"]);

/**
 * Syncs the folder that holds a renamed file, so the rename itself survives a crash. Windows
 * cannot open a folder for this and some file systems refuse; there it is skipped.
 */
async function syncFolder(path: string): Promise<void> {
  if (process.platform === "win32") return;
  let folder: FileHandle | undefined;
  try {
    folder = await open(dirname(path), "r");
    await folder.sync();
  } catch (cause) {
    const code = (cause as { code?: unknown } | null)?.code;
    if (typeof code !== "string" || !NO_FOLDER_SYNC.has(code)) throw cause;
  } finally {
    await folder?.close();
  }
}

/**
 * Encrypts `source` into `path` (mode 0600). It is written to `<path>.partial`, synced, renamed
 * into place only once every chunk is on disk and the folder synced, so `path` never holds a
 * truncated file and the rename is durable. On failure the partial file is removed, but only if
 * this call made it: a `.partial` that already existed is another writer's and is left alone.
 * Plaintext never reaches the disk.
 */
export async function writeEncryptedFile(
  path: string,
  key: FileKey,
  source: AsyncIterable<Uint8Array>,
): Promise<Result<void>> {
  const partial = `${path}.partial`;
  let written: Result<void> | undefined;
  let created = false;
  try {
    const handle = await open(partial, "wx", FILE_MODE);
    created = true;
    try {
      written = await writeStream(handle, key, source);
      if (written.ok) await handle.sync();
    } finally {
      await handle.close();
    }
    if (written.ok) {
      await rename(partial, path);
      created = false;
      await syncFolder(path);
    }
  } catch (cause) {
    written = err(writeFailed(cause));
  }
  if (!written.ok && created) await rm(partial, { force: true }).catch(() => undefined);
  return written;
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
