import { type FileHandle, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { type AaError, err, ok, type Result } from "@aa/core";
import { FILE_MODE } from "#src/layout.ts";

/** Writes all of `bytes` to `handle`, however many writes it takes. */
export async function writeAll(handle: FileHandle, bytes: Uint8Array): Promise<void> {
  for (let offset = 0; offset < bytes.byteLength; ) {
    offset += (await handle.write(bytes, offset)).bytesWritten;
  }
}

/** Errors that only say a folder cannot be opened or synced on this platform or file system. */
const NO_FOLDER_SYNC = new Set(["EISDIR", "EINVAL", "ENOTSUP", "EPERM", "EACCES", "EBADF"]);

/**
 * Syncs the folder that holds a renamed file, so the rename itself survives a crash. Windows
 * cannot open a folder for this and some file systems refuse; there it is skipped.
 */
export async function syncFolder(path: string): Promise<void> {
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
 * Writes `path` (mode 0600) through `write`: to `<path>.partial` first, synced, then renamed into
 * place only once `write` succeeded and the folder synced, so `path` never holds a truncated file
 * and the rename is durable. On failure the partial file is removed, but only if this call made
 * it: a `.partial` that already existed is another writer's and is left alone, and the write
 * fails with `failed`.
 */
export async function writeAtomically(
  path: string,
  write: (handle: FileHandle) => Promise<Result<void>>,
  failed: (cause: unknown) => AaError,
): Promise<Result<void>> {
  const partial = `${path}.partial`;
  let written: Result<void> | undefined;
  let created = false;
  try {
    const handle = await open(partial, "wx", FILE_MODE);
    created = true;
    try {
      written = await write(handle);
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
    written = err(failed(cause));
  }
  if (!written.ok && created) await rm(partial, { force: true }).catch(() => undefined);
  return written;
}

/** `writeAtomically` of a whole buffer. */
export const writeBytesAtomically = (
  path: string,
  bytes: Uint8Array,
  failed: (cause: unknown) => AaError,
): Promise<Result<void>> =>
  writeAtomically(
    path,
    async (handle) => {
      await writeAll(handle, bytes);
      return ok(undefined);
    },
    failed,
  );
