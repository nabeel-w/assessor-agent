import { ok } from "@aa/core";
import { mediaTypeForName } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";
import { isSafeEntryName } from "#src/tree/entry-name.ts";
import type { ZipEntry } from "#src/zip/central-directory.ts";
import { inflateExactly } from "#src/zip/inflate.ts";
import { decodeEntryName } from "#src/zip/names.ts";
import { canInflate, isDirectory, openZip, reserveEntry } from "#src/zip/verify.ts";

const FILE_TYPE_MASK = 0o170000;
const SYMLINK = 0o120000;

const isReadable = (entry: ZipEntry) =>
  canInflate(entry) && (entry.unixMode & FILE_TYPE_MASK) !== SYMLINK;

/**
 * The zip container (fflate inflates), on the checks in `verify.ts` that the pre-check of
 * zip-based documents shares: `openZip` before any entry is read, then `reserveEntry` for each
 * entry before it is inflated, and inflating stops at the declared size. Folders are skipped;
 * unsafe names, encrypted entries, links and unknown methods are recorded without being read; an
 * entry whose data does not inflate to its declared size is recorded as failed.
 */
export const parseZip: ContainerParser = async (bytes, ctx) => {
  const opened = openZip(bytes, ctx.budget);
  if (!opened.ok) return opened;
  for (const item of opened.value) {
    if (isDirectory(item.entry)) continue;
    const name = decodeEntryName(item.entry);
    if (!isSafeEntryName(name) || !isReadable(item.entry)) {
      const recorded = ctx.recordUnread(name, "unsupported");
      if (!recorded.ok) return recorded;
      continue;
    }
    const reserved = reserveEntry(item, ctx.budget);
    if (!reserved.ok) return reserved;
    const data = inflateExactly(item.data, item.entry.method, item.entry.declaredSize);
    const added =
      typeof data === "string"
        ? ctx.recordUnread(name, "failed")
        : await ctx.addChild({ name, bytes: data, declaredMediaType: mediaTypeForName(name) });
    if (!added.ok) return added;
  }
  return ok([]);
};
