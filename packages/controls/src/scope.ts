import { type Control, newestPerControl, type ScopeMark } from "@aa/core";

/**
 * Each control's scope (FR-4): its newest mark, by id order (ids are UUIDv7, so creation order).
 * Controls with no mark are in scope as their baseline puts them. Sorted by ISM id.
 */
export const currentScope = (marks: readonly ScopeMark[]): ScopeMark[] => newestPerControl(marks);

/** The controls of `baseline` in scope: all but those whose newest mark puts them out (FR-4). */
export function inScope(baseline: readonly Control[], marks: readonly ScopeMark[]): Control[] {
  const out = new Set(currentScope(marks).flatMap((mark) => (mark.inScope ? [] : [mark.ismId])));
  return baseline.filter((control) => !out.has(control.ismId));
}
