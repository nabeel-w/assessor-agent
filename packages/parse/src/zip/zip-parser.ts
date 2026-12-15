import { ok } from "@aa/core";
import { mediaTypeForName } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";
import type { ZipEntry } from "#src/zip/central-directory.ts";
import { inflateExactly } from "#src/zip/inflate.ts";
import { decodeEntryName, isDirectory } from "#src/zip/names.ts";
import {
  canInflate,
  inflateError,
  measureEntry,
  openZip,
  reserveEntry,
  streamsDeflate,
} from "#src/zip/verify.ts";

const FILE_TYPE_MASK = 0o170000;
const SYMLINK = 0o120000;

const isReadable = (entry: ZipEntry) =>
  canInflate(entry) && (entry.unixMode & FILE_TYPE_MASK) !== SYMLINK;

/**
 * The zip container (fflate inflates), on the checks in `verify.ts` that the pre-check of
 * zip-based documents shares: `openZip` before any entry is read, then `reserveEntry` for each
 * entry before it is inflated, and inflating stops at the declared size. Folders are skipped;
 * encrypted entries, links and unknown methods are recorded without being read; an entry whose
 * data does not inflate to its declared size is recorded as failed (a stored entry whose two
 * sizes differ never gets here: `openZip` refuses the zip, as a streaming reader would step over
 * it by the other size). An entry whose deflate stream
 * says where a streaming reader goes next (`streamsDeflate`) is measured even when it is not read,
 * and if it does not inflate exactly, the whole zip is refused: where that reader would go next
 * is then unknown. An entry whose name is unsafe
 * is read like any other, with its name withheld (`ContainerContext.addChild`). Local records the
 * directory does not list are recorded as refused, never read.
 */
export const parseZip: ContainerParser = async (bytes, ctx) => {
  const opened = openZip(bytes, ctx.budget);
  if (!opened.ok) return opened;
  for (const name of opened.value.unlisted) {
    const recorded = ctx.recordUnread(name, "refused");
    if (!recorded.ok) return recorded;
  }
  for (const item of opened.value.items) {
    const folder = isDirectory(item.entry);
    if (folder || !isReadable(item.entry)) {
      const measured = streamsDeflate(item.entry) ? measureEntry(item, ctx.budget) : ok(undefined);
      if (!measured.ok) return measured;
      if (folder) continue;
      const recorded = ctx.recordUnread(decodeEntryName(item.entry), "unsupported");
      if (!recorded.ok) return recorded;
      continue;
    }
    const name = decodeEntryName(item.entry);
    const reserved = reserveEntry(item, ctx.budget);
    if (!reserved.ok) return reserved;
    const data = inflateExactly(item.data, item.entry.method, item.entry.declaredSize);
    if (typeof data === "string" && streamsDeflate(item.entry)) return inflateError(data);
    const declaredMediaType = name === undefined ? undefined : mediaTypeForName(name);
    const added =
      typeof data === "string"
        ? ctx.recordUnread(name, "failed")
        : await ctx.addChild({ name, bytes: data, declaredMediaType });
    if (!added.ok) return added;
  }
  return ok([]);
};
