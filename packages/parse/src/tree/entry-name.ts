import { EntryName } from "@aa/core";

/** True if `name` passes the core `EntryName` rules, so it may be read and recorded. */
export function isSafeEntryName(name: string | undefined): name is string {
  return name !== undefined && EntryName.safeParse(name).success;
}
