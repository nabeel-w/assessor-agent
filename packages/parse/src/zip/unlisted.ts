import {
  DATA_DESCRIPTOR_FLAG,
  LOCAL_BYTES,
  LOCAL_SIGNATURE,
  UTF8_FLAG,
} from "#src/zip/local-header.ts";
import { decodeEntryName, isDirectory } from "#src/zip/names.ts";
import type { ZipItem } from "#src/zip/verify.ts";

const DESCRIPTOR_SIGNATURE = 0x08074b50;
const U32_MAX = 0xffffffff;

interface Gap {
  readonly start: number;
  readonly end: number;
  /** True if the entry before the gap has its sizes in a data descriptor (flag bit 3). */
  readonly afterDescriptor: boolean;
}

/** The spans before the directory that no listed entry takes up, in file order. */
function gaps(items: readonly ZipItem[], directoryAt: number): Gap[] {
  const found: Gap[] = [];
  let start = 0;
  let afterDescriptor = false;
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    if (item.start > start) found.push({ start, end: item.start, afterDescriptor });
    start = item.end;
    afterDescriptor = (item.entry.flags & DATA_DESCRIPTOR_FLAG) !== 0;
  }
  if (directoryAt > start) found.push({ start, end: directoryAt, afterDescriptor });
  return found;
}

/**
 * Where a streaming reader would look for the next local header in `gap`: right at its start, or
 * after the entry's data descriptor (12 or 20 bytes, 16 or 24 with its own signature).
 */
function firstRecord(view: DataView, gap: Gap): number | undefined {
  const signed =
    gap.start + 4 <= view.byteLength && view.getUint32(gap.start, true) === DESCRIPTOR_SIGNATURE;
  const skips = !gap.afterDescriptor ? [0] : signed ? [16, 24] : [12, 20];
  return skips
    .map((skip) => gap.start + skip)
    .find((at) => at + LOCAL_BYTES <= gap.end && view.getUint32(at, true) === LOCAL_SIGNATURE);
}

/**
 * The names of the local records a zip holds that its central directory does not list, as a
 * streaming reader (Java's `ZipInputStream`) would find them: from the start of the file and
 * after each listed entry, record after record. None is read; the inventory lists each, so a zip
 * cannot hide a file from it that such a reader shows. A record whose sizes follow its data ends
 * the run, since where it ends is not known. Folders are left out; a name that cannot be decoded
 * comes back undefined. At most `max` + 1 names, which is past what the inventory may hold.
 */
export function unlistedLocals(
  bytes: Uint8Array,
  items: readonly ZipItem[],
  directoryAt: number,
  max: number,
): (string | undefined)[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const names: (string | undefined)[] = [];
  for (const gap of gaps(items, directoryAt)) {
    let at = firstRecord(view, gap);
    while (at !== undefined && names.length <= max) {
      const flags = view.getUint16(at + 6, true);
      const compressed = view.getUint32(at + 18, true);
      const nameEnd = at + LOCAL_BYTES + view.getUint16(at + 26, true);
      if (nameEnd > gap.end) break;
      const record = {
        nameBytes: bytes.subarray(at + LOCAL_BYTES, nameEnd),
        utf8: (flags & UTF8_FLAG) !== 0,
      };
      if (!isDirectory(record)) names.push(decodeEntryName(record));
      if ((flags & DATA_DESCRIPTOR_FLAG) !== 0 || compressed === U32_MAX) break;
      const next = nameEnd + view.getUint16(at + 28, true) + compressed;
      const more = next + LOCAL_BYTES <= gap.end && view.getUint32(next, true) === LOCAL_SIGNATURE;
      at = more ? next : undefined;
    }
  }
  return names;
}
