import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { aaError, BlobId, err, fromPromise, ok, type Result } from "@aa/core";
import { type PlaintextSink, readEncryptedFile, writeEncryptedFile } from "#src/encrypted-file.ts";
import { ioError } from "#src/io-error.ts";
import type { StoreKeys } from "#src/keys.ts";
import { FOLDER_MODE } from "#src/layout.ts";

/**
 * An encrypted scratch file in the engagement's `tmp/` folder (BUILD-SPEC, Architecture: no
 * plaintext temp files). It is sealed under a key that exists only in this process, so it cannot
 * be read after the session locks, the store closes or the process ends.
 */
export interface TempFile {
  /** Writes the file's whole content; a second write is refused, unless the first got no key. */
  write(source: AsyncIterable<Uint8Array>): Promise<Result<void>>;
  /** Reads it back with the completion rule of `PlaintextSink`. */
  read(sink: PlaintextSink): Promise<Result<void>>;
  /** Deletes it; harmless if it was never written. */
  remove(): Promise<void>;
}

const WRITTEN = aaError("USER_CONFLICT", "The temp file was already written");
const clearFailed = ioError("Clearing the temp folder failed");

export function newTempFile(folder: string, keys: StoreKeys): TempFile {
  const id = BlobId.generate();
  const path = join(folder, `${id}.enc`);
  let used = false;
  return {
    async write(source) {
      if (used) return err(WRITTEN);
      const key = await keys.tempFileKey(id);
      if (!key.ok) return key;
      // Marked only once the key is in hand, so a write refused while locked can be tried again.
      if (used) return err(WRITTEN);
      used = true;
      return writeEncryptedFile(path, key.value, source);
    },
    async read(sink) {
      const key = await keys.tempFileKey(id);
      return key.ok ? readEncryptedFile(path, key.value, sink) : key;
    },
    remove: () => rm(path, { force: true }),
  };
}

/** Empties `tmp/`: temp files from this or any earlier run, which no key can open any more. */
export async function clearTempFolder(folder: string): Promise<Result<void>> {
  const cleared = await fromPromise(
    rm(folder, { recursive: true, force: true }).then(() =>
      mkdir(folder, { recursive: true, mode: FOLDER_MODE }),
    ),
    clearFailed,
  );
  return cleared.ok ? ok(undefined) : cleared;
}
