/**
 * Orders strings by UTF-16 code unit, never by locale, so a sorted list is the same on every
 * machine, in every locale and whatever ICU collation ignores (`localeCompare` treats U+0000 as
 * nothing and folds case at its first level, #130). The one comparator for rule output, release
 * files, evaluation reports and the search index.
 */
export function byCodeUnit(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
