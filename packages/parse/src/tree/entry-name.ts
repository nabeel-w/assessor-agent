import { EntryName, isEntryPlaceholder } from "@aa/core";

/**
 * True if `name` passes the core `EntryName` rules, so it may be read and recorded under it. A
 * name of the placeholder form `entry-N` does not: it is withheld like an unsafe one, so a real
 * file cannot be taken for a withheld name's placeholder (issue #98).
 */
export function isSafeEntryName(name: string | undefined): name is string {
  return name !== undefined && !isEntryPlaceholder(name) && EntryName.safeParse(name).success;
}
