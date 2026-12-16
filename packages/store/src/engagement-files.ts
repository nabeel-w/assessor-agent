import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { aaError, fromPromise, ok, type Result } from "@aa/core";
import { syncFolder } from "#src/atomic-file.ts";
import { ioError } from "#src/io-error.ts";
import { destructionRecordPath, type EngagementPaths, FOLDER_MODE } from "#src/layout.ts";
import { readPlainFile, shredFile, writePlainFile } from "#src/plain-file.ts";

/**
 * The engagement's plaintext manifest, `engagement.toml`, and what `aa destroy` does on disk.
 * `@aa/core`'s `EngagementManifest` owns the manifest's fields; the CLI encodes it.
 */

/** Far above any real manifest (about 2 KiB): a larger file is not one we wrote. */
const MAX_MANIFEST_BYTES = 64 * 1024;
/** Far above any real destruction record (well under 1 KiB). */
const MAX_RECORD_BYTES = 16 * 1024;

const MANIFEST_TOO_LARGE = aaError("SECURITY_TAMPER_DETECTED", "engagement.toml is not a manifest");
const RECORD_TOO_LARGE = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The file is not a destruction record",
);
const readManifestFailed = ioError("Reading engagement.toml failed");
const writeManifestFailed = ioError("Writing engagement.toml failed");
const removeFailed = ioError("Removing the engagement folder failed");
const readRecordFailed = ioError("Reading the destruction record failed");
const writeRecordFailed = ioError("Writing the destruction record failed");

/** The manifest's text, or null when the engagement has none (unknown, or half made). */
export const readManifest = (paths: EngagementPaths): Promise<Result<string | null>> =>
  readPlainFile(paths.manifest, MAX_MANIFEST_BYTES, MANIFEST_TOO_LARGE, readManifestFailed);

/** Writes the manifest atomically; `aa init` writes it last, so the engagement exists from then. */
export const writeManifest = (paths: EngagementPaths, text: string): Promise<Result<void>> =>
  writePlainFile(paths.manifest, text, writeManifestFailed);

const setAsideFailed = ioError("Setting engagement.toml aside failed");

/**
 * `aa destroy`'s point of no return: renames the manifest to `engagement.toml.destroying` in one
 * atomic step. An error means the manifest is untouched; once it succeeds, the engagement no
 * longer loads, and a re-run finds the destruction record and finishes. Syncing the folder is
 * best effort: a crash that loses the rename brings back the intact manifest, which a re-run
 * destroys again from the start.
 */
export async function setAsideManifest(paths: EngagementPaths): Promise<Result<void>> {
  const moved = await fromPromise(rename(paths.manifest, paths.destroying), setAsideFailed);
  if (moved.ok) await syncFolder(paths.destroying).catch(() => undefined);
  return moved;
}

/**
 * Overwrites and removes the manifest set aside by `aa destroy`, and one still at its usual name
 * (a destroy from before the set-aside step, or a manifest that no longer parses); missing is ok.
 * The manifest holds the passphrase and recovery wraps of the data key and the sealed audit
 * signing key, so this erases those wraps on this device. It cannot reach a copy made earlier (a
 * backup, a snapshot, a sync copy, an old block on an SSD): such a copy, with the passphrase or
 * the recovery code, still opens any surviving copy of the engagement's encrypted files.
 */
export async function shredManifest(paths: EngagementPaths): Promise<Result<void>> {
  const setAside = await shredFile(paths.destroying);
  return setAside.ok ? shredFile(paths.manifest) : setAside;
}

/** Removes the engagement folder and everything in it; a missing folder is ok. */
export const removeEngagementFolder = (paths: EngagementPaths): Promise<Result<void>> =>
  fromPromise(rm(paths.root, { recursive: true, force: true }), removeFailed);

/** The record's text, or null when the engagement was not destroyed here. */
export function readDestructionRecord(
  dataRoot: string,
  engagementId: string,
): Promise<Result<string | null>> {
  const path = destructionRecordPath(dataRoot, engagementId);
  if (!path.ok) return Promise.resolve(path);
  return readPlainFile(path.value, MAX_RECORD_BYTES, RECORD_TOO_LARGE, readRecordFailed);
}

/** Writes the record atomically (0600) in `destroyed/` (0700); returns its path. */
export async function writeDestructionRecord(
  dataRoot: string,
  engagementId: string,
  text: string,
): Promise<Result<string>> {
  const path = destructionRecordPath(dataRoot, engagementId);
  if (!path.ok) return path;
  const folder = dirname(path.value);
  const made = await fromPromise(
    mkdir(folder, { recursive: true, mode: FOLDER_MODE }),
    writeRecordFailed,
  );
  if (!made.ok) return made;
  const written = await writePlainFile(path.value, text, writeRecordFailed);
  return written.ok ? ok(path.value) : written;
}

/** Removes a record that turned out premature (the keys could not be erased); missing is ok. */
export async function removeDestructionRecord(
  dataRoot: string,
  engagementId: string,
): Promise<Result<void>> {
  const path = destructionRecordPath(dataRoot, engagementId);
  if (!path.ok) return path;
  return fromPromise(rm(path.value, { force: true }), writeRecordFailed);
}
