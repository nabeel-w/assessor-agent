import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { aaError, err, type IngestSkipReason, ok, type Result } from "@aa/core";

/** One regular file the walk found. */
export interface FoundFile {
  /** Where it is on this machine, to read it. */
  readonly absolutePath: string;
  /**
   * The path the store keeps: the ingested folder's own name, then the path inside it, with `/`
   * between folders whatever the platform, so the same folder gives the same paths from any
   * place and any machine. Ingesting one file keeps only its name.
   */
  readonly storedPath: string;
  readonly sizeBytes: number;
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
 * is not a regular file or folder are counted as skipped. Nothing is opened but folders.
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
    const files = [{ absolutePath: top, storedPath: name, sizeBytes: info.size }];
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
      else files.push({ absolutePath: path, storedPath, sizeBytes: await sizeOf(path) });
    }
  };
  await visit(top, name);
  if (unreadableFolders[0] === name) return err(UNREADABLE);
  return ok({ files, skipped, unreadableFolders });
}

/** The file's size now, or 0 if it went away: reading it later decides what becomes of it. */
const sizeOf = (path: string): Promise<number> =>
  stat(path).then(
    (info) => info.size,
    () => 0,
  );
