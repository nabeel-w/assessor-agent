import type { IsmId, ScopeMark } from "@aa/core";

/**
 * Each control's scope (FR-4): its newest mark, by id order (ids are UUIDv7, so creation order).
 * Controls with no mark are in scope as their baseline puts them. Sorted by ISM id.
 */
export function currentScope(marks: readonly ScopeMark[]): ScopeMark[] {
  const newest = new Map<IsmId, ScopeMark>();
  for (const mark of [...marks].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    newest.set(mark.ismId, mark);
  }
  return [...newest.values()].sort((a, b) => (a.ismId < b.ismId ? -1 : 1));
}
