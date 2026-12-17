import { newestPerControl, type ScopeMark } from "@aa/core";

/**
 * Each control's scope (FR-4): its newest mark, by id order (ids are UUIDv7, so creation order).
 * Controls with no mark are in scope as their baseline puts them. Sorted by ISM id.
 */
export const currentScope = (marks: readonly ScopeMark[]): ScopeMark[] => newestPerControl(marks);
