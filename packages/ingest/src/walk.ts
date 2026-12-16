import type { BigIntStats, Dirent } from "node:fs";
import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { aaError, err, type IngestSkipReason, ok, type Result } from "@aa/core";

/**
 * Which file a path named when the walk saw it: its device and inode (`lstat`), which reading it
 * later must find again, so a file replaced after the walk is not read in its place.
 */
export interface FileIdentity {
  readonly dev: bigint;
  readonly ino: bigint;
}

/** One regular file the walk found. */
export interface FoundFile {
  /** Where it is on this machine, to read it; never a link, so it opens without following one. */
  readonly absolutePath: string;
  /**
   * The path the store keeps: the ingested folder's own name, then the path inside it, with `/`
   * between folders whatever the platform, so the same folder gives the same paths from any
   * place and any machine. Ingesting one file keeps only its name.
   */
  readonly storedPath: string;
  readonly sizeBytes: number;
  /** Null when it could not be examined (it went away, or may not be read): it is unreadable. */
  readonly identity: FileIdentity | null;
}

/** What the walk found under one path, in a stable order (by name, folder by folder). */
export interface WalkResult {
  readonly files: readonly FoundFile[];
  readonly skipped: Readonly<Record<IngestSkipReason, number>>;
  /** Stored-form paths of folders that could not be listed; nothing under them was found. */
  readonly unreadableFolders: readonly string[];
}

export interface WalkOptions {
  /** Keep names that start with a dot, which the walk otherwise leaves out. */
  readonly includeHidden?: boolean | undefined;
}

const NOT_FOUND = aaError("USER_NOT_FOUND", "The evidence path does not exist");
const NOT_FILE_OR_FOLDER = aaError(
  "USER_INVALID_ARGUMENT",
  "The evidence path is neither a file nor a folder",
);
const UNREADABLE = aaError("USER_INVALID_ARGUMENT", "The evidence path cannot be read");

/** Code-unit order, so the walk order does not depend on the machine's locale. */
const byName = (a: Dirent, b: Dirent) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * Finds the evidence under `root` (FR-10). `root` itself may be a link, since the assessor named
 * it; below it, symbolic links and junctions are never followed, so the walk cannot leave the
 * folder or loop, and they, names starting with a dot (unless `includeHidden`) and anything that
 * is not a regular file or folder are counted as skipped. Each file is examined with `lstat`
 * (not followed), and its size and identity kept for reading it (source.ts). Nothing is opened
 * but folders.
 */
export async function walkEvidence(
  root: string,
  options: WalkOptions = {},
): Promise<Result<WalkResult>> {
  const top = resolve(root);
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(top);
  } catch (cause) {
    const code = (cause as { code?: unknown } | null)?.code;
    return err(code === "ENOENT" || code === "ENOTDIR" ? NOT_FOUND : UNREADABLE);
  }
  const name = basename(top) || "evidence";
  const skipped: Record<IngestSkipReason, number> = { symlink: 0, hidden: 0, special: 0 };
  if (info.isFile()) {
    // The file the link names, by its own path, so reading it follows no link either.
    const real = await realpath(top).then(
      (path) => path,
      () => null,
    );
    if (real === null) return err(UNREADABLE);
    const examined = await examine(real);
    if (examined === undefined || !examined.isFile()) return err(UNREADABLE);
    const files = [foundFile(real, name, examined)];
    return ok({ files, skipped, unreadableFolders: [] });
  }
  if (!info.isDirectory()) return err(NOT_FILE_OR_FOLDER);

  const files: FoundFile[] = [];
  const unreadableFolders: string[] = [];
  const visit = async (folder: string, stored: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = (await readdir(folder, { withFileTypes: true })).toSorted(byName);
    } catch {
      unreadableFolders.push(stored);
      return;
    }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      const storedPath = `${stored}/${entry.name}`;
      if (entry.isSymbolicLink()) skipped.symlink += 1;
      else if (entry.name.startsWith(".") && options.includeHidden !== true) skipped.hidden += 1;
      else if (entry.isDirectory()) await visit(path, storedPath);
      else if (!entry.isFile()) skipped.special += 1;
      else {
        // What the name is now, not followed: it may have been replaced since it was listed.
        const examined = await examine(path);
        if (examined?.isSymbolicLink() === true) skipped.symlink += 1;
        else if (examined !== undefined && !examined.isFile()) skipped.special += 1;
        else files.push(foundFile(path, storedPath, examined ?? null));
      }
    }
  };
  await visit(top, name);
  if (unreadableFolders[0] === name) return err(UNREADABLE);
  return ok({ files, skipped, unreadableFolders });
}

/** `lstat` of `path` (not followed), or undefined if it went away or may not be examined. */
const examine = (path: string): Promise<BigIntStats | undefined> =>
  lstat(path, { bigint: true }).then(
    (info) => info,
    () => undefined,
  );

const foundFile = (absolutePath: string, storedPath: string, info: BigIntStats | null) => ({
  absolutePath,
  storedPath,
  sizeBytes: info === null ? 0 : Number(info.size),
  identity: info === null ? null : { dev: info.dev, ino: info.ino },
});
