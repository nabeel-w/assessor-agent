/** One compound-file directory entry as msgreader reads it (`convertProperty`). */
export interface DirectoryEntry {
  readonly type: number;
  readonly start: number;
  readonly size: number;
  readonly left: number;
  readonly right: number;
  readonly child: number;
}

/**
 * The most directory entries a message may hold: 32 MiB of directory at 128 bytes each. An
 * Outlook message holds tens of entries for itself and for each recipient and attachment, so
 * this is far past any honest message while bounding msgreader's work per entry.
 */
export const MAX_DIRECTORY_ENTRIES = 1 << 18;

/** `ok`; `shared` if an entry is reached through two links; `broken` if a link leaves the list. */
export type DirectoryTree = "ok" | "shared" | "broken";

/** The directory entry types msgreader reads (MS-CFB 2.6.1); any other is an empty slot. */
export const ENTRY_TYPE: Readonly<Record<"storage" | "stream" | "root", number>> = Object.freeze({
  storage: 1,
  stream: 2,
  root: 5,
});

const NO_INDEX = -1;

/** msgreader keeps links only on storages, streams and the root; any other type has none. */
const hasLinks = (entry: DirectoryEntry) => Object.values(ENTRY_TYPE).includes(entry.type);

/**
 * Walks the directory tree from entry 0 the way msgreader's `createPropertyHierarchy` does: the
 * root's child, then for each entry reached its left and right siblings and, for a storage, its
 * child. msgreader checks for cycles only within one storage, afresh for each, so storages that
 * share a child would have it build and copy that subtree once per parent: 2^k times for k
 * levels of two storages sharing the next. Here one visited set covers the whole file, and an
 * entry reached a second time is `shared`, so the walk visits each entry at most once. An honest
 * compound file gives every entry exactly one parent.
 */
export function directoryTree(entries: readonly DirectoryEntry[]): DirectoryTree {
  const visited = new Uint8Array(entries.length);
  visited[0] = 1;
  const pending = [entries[0]?.child ?? NO_INDEX];
  while (pending.length > 0) {
    const index = pending.pop() as number;
    if (index === NO_INDEX) continue;
    const entry = entries[index];
    if (entry === undefined) return "broken";
    if (visited[index] === 1) return "shared";
    visited[index] = 1;
    if (!hasLinks(entry)) continue;
    pending.push(entry.left, entry.right);
    if (entry.type === ENTRY_TYPE.storage) pending.push(entry.child);
  }
  return "ok";
}
