import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type AaError, aaError, err, ok, type Result, type SealedFile } from "@aa/core";
import { sha256, sha256Of } from "@aa/crypto";

/**
 * The file work of a sealed pack: plaintext is written only into the new folder or file the
 * assessor named with `--out` (BUILD-SPEC, Runtime rules), never over anything already there,
 * and readable by its owner only.
 */

const FOLDER_MODE = 0o700;
const FILE_MODE = 0o600;

const EXISTS = aaError("USER_CONFLICT", "--out: something is already there; name a new path");
const writeFailed = (cause: unknown) =>
  aaError("INTERNAL_IO", "--out: the file could not be written", cause);
const readFailed = (cause: unknown) => aaError("INTERNAL_IO", "Reading a file failed", cause);

const codeOf = (cause: unknown): unknown => (cause as { code?: unknown } | null)?.code;

/** Runs a write, mapping "already there" to USER_CONFLICT and anything else to INTERNAL_IO. */
async function attempt(write: () => Promise<unknown>): Promise<Result<void>> {
  try {
    await write();
    return ok(undefined);
  } catch (cause) {
    return err(codeOf(cause) === "EEXIST" ? EXISTS : writeFailed(cause));
  }
}

/** Creates `path` as a new folder, private to its owner; its parent must exist. */
export const makeNewFolder = (path: string): Promise<Result<void>> =>
  attempt(() => mkdir(path, { mode: FOLDER_MODE }));

/** Writes `bytes` to `path`, which must not exist, private to its owner. */
export const writeNewFile = (path: string, bytes: string | Uint8Array): Promise<Result<void>> =>
  attempt(() => writeFile(path, bytes, { flag: "wx", mode: FILE_MODE }));

/** The pack path `path` (relative, `/`-separated) under `root`. */
export const packPath = (root: string, path: string): string => join(root, ...path.split("/"));

/**
 * Writes a pack file at `path` under `root`, making its folders, and returns its manifest line:
 * the SHA-256 and size of the bytes written.
 */
export async function writePackFile(
  root: string,
  path: string,
  bytes: Uint8Array,
): Promise<Result<SealedFile>> {
  const target = packPath(root, path);
  const parts = path.split("/").slice(0, -1);
  if (parts.length > 0) {
    const made = await attempt(() =>
      mkdir(join(root, ...parts), { recursive: true, mode: FOLDER_MODE }),
    );
    if (!made.ok) return made;
  }
  const written = await writeNewFile(target, bytes);
  if (!written.ok) return written;
  return ok({ path, sha256: sha256Of(bytes).toHex(), sizeBytes: bytes.byteLength });
}

/** A file's whole content. */
export async function readFileBytes(path: string): Promise<Result<Uint8Array>> {
  try {
    return ok(await Bun.file(path).bytes());
  } catch (cause) {
    return err(readFailed(cause));
  }
}

/** The SHA-256 and size of a file's content, read as a stream. */
export async function hashFile(path: string): Promise<Result<Omit<SealedFile, "path">>> {
  const hasher = sha256();
  let sizeBytes = 0;
  try {
    for await (const piece of Bun.file(path).stream()) {
      hasher.update(piece);
      sizeBytes += piece.byteLength;
    }
  } catch (cause) {
    return err(readFailed(cause));
  }
  return ok({ sha256: hasher.digest().toHex(), sizeBytes });
}

/** What a folder holds: its regular files, and anything that is neither a file nor a folder. */
export interface FolderListing {
  /** Relative, `/`-separated paths, sorted. */
  readonly files: readonly string[];
  /** Symbolic links, devices, sockets: never followed or read. */
  readonly other: readonly string[];
}

/** Lists every regular file under `root`, at any depth; a missing folder is `missing`. */
export async function listFolder(root: string, missing: AaError): Promise<Result<FolderListing>> {
  const files: string[] = [];
  const other: string[] = [];
  const walk = async (relative: readonly string[]): Promise<void> => {
    for (const entry of await readdir(join(root, ...relative), { withFileTypes: true })) {
      const parts = [...relative, entry.name];
      if (entry.isDirectory()) await walk(parts);
      else (entry.isFile() ? files : other).push(parts.join("/"));
    }
  };
  try {
    await walk([]);
  } catch (cause) {
    return err(codeOf(cause) === "ENOENT" ? missing : readFailed(cause));
  }
  return ok({ files: files.toSorted(), other: other.toSorted() });
}
