import { constants, type Dirent, existsSync } from "node:fs";
import { type FileHandle, lstat, open, readdir, readlink } from "node:fs/promises";
import { join } from "node:path";

/**
 * Listing the assessor's folders without following a link, even one swapped in while the walk
 * runs (BUILD-SPEC default 4), and checking later that a file is still reached through the same
 * folders.
 *
 * On Linux, where `/proc/self/fd/<fd>` names an open handle, each folder is opened without
 * following a link (`O_DIRECTORY | O_NOFOLLOW`), listed from that handle, and every name in it
 * examined or opened through that handle, so the walk is exact: a folder or file swapped for a
 * link at any moment is never followed, as with `openat`. A file is later checked to be the
 * very file at its found path by reading back the path of its open handle.
 *
 * Elsewhere (macOS, Windows, Linux with no `/proc`), a folder is examined with `lstat` before it
 * is listed and again right after, and refused if it is not the same folder both times; a file is
 * later checked by examining each folder above it again, once it is open. What that leaves is a
 * double swap timed to the gap between two `lstat` calls (swapped for a link, then back): this is
 * the documented limit of the portable walk.
 */

/** A folder the walk listed: its path, and its device and inode when it was listed. */
export interface FolderIdentity {
  readonly path: string;
  readonly dev: bigint;
  readonly ino: bigint;
}

/** Why a folder found by the walk could not be listed. */
export type FolderFailure = "unreadable" | "changed_while_reading";

/** Tests only: called around each folder's listing, so a test can change the tree right there. */
export interface WalkHooks {
  /** The folder is opened (or examined) and about to be listed. */
  readonly beforeList?: ((path: string) => Promise<void> | void) | undefined;
  /** The folder is listed; nothing in it has been examined yet. */
  readonly afterList?: ((path: string) => Promise<void> | void) | undefined;
}

/** True where `/proc/self/fd/<fd>` names an open handle: the walk and the reads are then exact. */
export const FD_PATHS = process.platform === "linux" && existsSync("/proc/self/fd");

const fdPath = (handle: FileHandle) => `/proc/self/fd/${handle.fd}`;

/** A folder, listed, and how to name a path in it. */
export interface ListedFolder {
  readonly identity: FolderIdentity;
  /** Its entries, by name in code-unit order (the same on every machine and locale). */
  readonly entries: readonly Dirent[];
  /** A path to the entry `name` in this very folder, for examining or opening it. */
  child(name: string): string;
  close(): Promise<void>;
}

export type OpenedFolder =
  | { readonly kind: "listed"; readonly folder: ListedFolder }
  | { readonly kind: "failed"; readonly reason: FolderFailure };

/** Where a folder is: its path as shown, and the path that reaches it (through its parent's handle). */
export interface FolderPlace {
  readonly path: string;
  readonly reach: string;
}

const byName = (a: Dirent, b: Dirent) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const codeOf = (cause: unknown) => (cause as { code?: unknown } | null)?.code;
const failed = (reason: FolderFailure): OpenedFolder => ({ kind: "failed", reason });

/** Read-only, a folder, and never a link in the last part of the path. */
const FOLDER_FLAGS =
  constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0);

/** `lstat` (not followed) with exact device and inode, or undefined if it cannot be examined. */
export const examine = (path: string) =>
  lstat(path, { bigint: true }).then(
    (info) => info,
    () => undefined,
  );

/**
 * Opens the folder at `place` and lists it, exactly (through its handle) when `exact`, else by
 * path between two `lstat` calls. A link or anything but a folder where a folder was listed, or
 * another folder after the listing than before it, is `changed_while_reading`.
 */
export async function openFolder(
  place: FolderPlace,
  exact: boolean,
  hooks: WalkHooks = {},
): Promise<OpenedFolder> {
  return exact ? openByHandle(place, hooks) : openByPath(place, hooks);
}

async function openByHandle(place: FolderPlace, hooks: WalkHooks): Promise<OpenedFolder> {
  let handle: FileHandle;
  try {
    handle = await open(place.reach, FOLDER_FLAGS);
  } catch (cause) {
    const code = codeOf(cause);
    return failed(code === "ELOOP" || code === "ENOTDIR" ? "changed_while_reading" : "unreadable");
  }
  const close = () => handle.close().catch(() => undefined);
  try {
    const info = await handle.stat({ bigint: true });
    await hooks.beforeList?.(place.path);
    const entries = (await readdir(fdPath(handle), { withFileTypes: true })).toSorted(byName);
    await hooks.afterList?.(place.path);
    const identity = { path: place.path, dev: info.dev, ino: info.ino };
    const child = (name: string) => `${fdPath(handle)}/${name}`;
    return { kind: "listed", folder: { identity, entries, child, close } };
  } catch {
    await close();
    return failed("unreadable");
  }
}

async function openByPath(place: FolderPlace, hooks: WalkHooks): Promise<OpenedFolder> {
  const before = await examine(place.reach);
  if (before === undefined) return failed("unreadable");
  if (!before.isDirectory()) return failed("changed_while_reading");
  await hooks.beforeList?.(place.path);
  let entries: Dirent[];
  try {
    entries = (await readdir(place.reach, { withFileTypes: true })).toSorted(byName);
  } catch {
    return failed("unreadable");
  }
  const after = await examine(place.reach);
  if (after?.isDirectory() !== true || after.dev !== before.dev || after.ino !== before.ino) {
    return failed("changed_while_reading");
  }
  await hooks.afterList?.(place.path);
  const identity = { path: place.path, dev: before.dev, ino: before.ino };
  const child = (name: string) => join(place.reach, name);
  return { kind: "listed", folder: { identity, entries, child, close: async () => undefined } };
}

/**
 * True if the open `handle` is still reached at `path` through the same folders the walk listed:
 * each folder in `folders` is the same folder (`lstat`, not followed), and, when `exact`, the
 * handle's own path is `path`. Checked after the open, so a folder swapped for a link before it is
 * seen; and, where `exact`, whatever was swapped and back.
 */
export async function reachedThrough(
  handle: FileHandle,
  path: string,
  folders: readonly FolderIdentity[],
  exact: boolean,
): Promise<boolean> {
  for (const folder of folders) {
    const now = await examine(folder.path);
    if (now?.isDirectory() !== true || now.dev !== folder.dev || now.ino !== folder.ino) {
      return false;
    }
  }
  if (!exact) return true;
  const named = await readlink(fdPath(handle)).catch(() => undefined);
  return named === path;
}
