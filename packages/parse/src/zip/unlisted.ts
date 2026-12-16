import { err, ok, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import {
  DATA_DESCRIPTOR_FLAG,
  LOCAL_BYTES,
  LOCAL_SIGNATURE,
  readLocal,
  storedSizesDiffer,
  UTF8_FLAG,
} from "#src/zip/local-header.ts";
import { decodeEntryName, isDirectory } from "#src/zip/names.ts";
import type { ZipItem } from "#src/zip/verify.ts";

const DESCRIPTOR_SIGNATURE = 0x08074b50;

const streams = (flags: number) => (flags & DATA_DESCRIPTOR_FLAG) !== 0;

/**
 * Where a streaming reader goes after an entry whose sizes follow its data (flag bit 3) and end
 * at `end`: past its data descriptor, 12 or 20 bytes (16 or 24 with its own signature), as the
 * writer used 32 or 64-bit sizes. Exactly one of the two must land on `next` (the next listed
 * entry, or the directory) or on another local header before it; undefined if neither or both
 * do, since a reader could then go either way.
 */
function pastDescriptor(view: DataView, end: number, next: number): number | undefined {
  const signed = view.getUint32(end, true) === DESCRIPTOR_SIGNATURE;
  const landings = (signed ? [16, 24] : [12, 20])
    .map((skip) => end + skip)
    .filter(
      (at) => at === next || (at + 4 <= next && view.getUint32(at, true) === LOCAL_SIGNATURE),
    );
  return landings.length === 1 ? landings[0] : undefined;
}

/**
 * Walks a zip from its first byte to its central directory the way a streaming reader (Java's
 * `ZipInputStream`) does, record after record, and returns the names of the local records it
 * meets that the directory does not list. A listed entry is stepped over by its span, which
 * `openZip` has made the one such a reader steps over: its local sizes are the central ones, a
 * stored entry's two sizes are equal (`storedSizesDiffer`), so stepping by either lands on the
 * same byte, and a deflate stream must end exactly where that span does (`inflate.ts`), with or
 * without flag bit 3; after a bit-3 entry comes its data descriptor (`pastDescriptor`). An
 * unlisted record is stepped over by its local sizes, which must be equal if it is stored. The
 * walk must land on every listed entry, in file order, and on the directory: anything else (bytes
 * that are no local header, an unlisted record that runs into a listed entry or the directory,
 * one whose sizes follow its data, so that only inflating it would say where it ends, a stored
 * one whose sizes differ) is unreadable, since a reader could find records there that the
 * inventory would not list. No honest writer leaves unlisted records at all.
 *
 * None of the records found is read; the inventory lists each as refused. What is guaranteed is
 * agreement with `ZipInputStream`'s walk for the hiding shapes the tests build
 * (`test/support/hidden-locals.ts`, checked against Java 21): every record it lists in those, the
 * inventory lists too. Readers that walk another way are not covered. One known case: a stored
 * bit-3 entry whose data holds a data descriptor (`PK\7\8`) that matches the bytes before it, then
 * a local record. Java refuses stored bit-3 entries; a reader that scans for the descriptor
 * signature (some Node streaming unzippers) could stop at the fake one and find that record.
 * Folders are left out; a name that cannot be decoded comes back undefined. At most `max` + 1
 * names, which is past what the inventory may hold.
 */
export function unlistedLocals(
  bytes: Uint8Array,
  items: readonly ZipItem[],
  directoryAt: number,
  max: number,
): Result<(string | undefined)[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const listed = [...items].sort((a, b) => a.start - b.start);
  const names: (string | undefined)[] = [];
  const startOf = (index: number) => listed[index]?.start ?? directoryAt;
  let at = 0;
  let index = 0;
  while (at !== directoryAt || index < listed.length) {
    const target = startOf(index);
    const item = listed[index];
    if (at === target && item !== undefined) {
      index += 1;
      const after = streams(item.entry.flags)
        ? pastDescriptor(view, item.end, startOf(index))
        : item.end;
      if (after === undefined) return err(PARSE_ERRORS.unreadable);
      at = after;
      continue;
    }
    const record = at < target ? readLocal(view, at, target) : undefined;
    const unknownEnd = record === undefined || streams(record.flags) || storedSizesDiffer(record);
    if (unknownEnd) return err(PARSE_ERRORS.unreadable);
    const name = {
      nameBytes: bytes.subarray(at + LOCAL_BYTES, record.nameEnd),
      utf8: (record.flags & UTF8_FLAG) !== 0,
    };
    if (names.length <= max && !isDirectory(name)) names.push(decodeEntryName(name));
    at = record.dataStart + record.compressedSize;
  }
  return ok(names);
}
