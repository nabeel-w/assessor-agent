import { LOCAL_BYTES, LOCAL_SIGNATURE } from "#src/zip/local-header.ts";
import type { ZipItem } from "#src/zip/verify.ts";
import { U32_MAX } from "#src/zip/zip64.ts";

const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_BYTES = 46;
const EOCD_BYTES = 22;
const U16_MAX = 0xffff;
/** "Version needed to extract" 2.0: deflate, folders, no Zip64. */
const VERSION = 20;
/** Flags kept: the deflate option bits 1 and 2, and the UTF-8 flag (bit 11). Bit 3 never is. */
const KEPT_FLAGS = 0x0806;
/** 1 January 1980, the first MS-DOS date, for every entry: no time from the input survives. */
const DOS_DATE = 0x0021;

/**
 * The canonical copy of a verified zip, the only form in which a zip-based document reaches its
 * leaf parser. For each item, in central-directory order: a fresh local header with the central
 * record's name, method, CRC and sizes, flag bit 3 cleared and no extra field, then exactly the
 * verified compressed bytes. After the items, a fresh central directory with the same fields and
 * the new offsets, then an end record with no comment. Nothing else of the input survives, so
 * every reader finds one end record, one directory and the sizes that were measured. Undefined
 * if a value does not fit the 32-bit fields or there are 65,535 entries or more, which the parse
 * limits never let through.
 *
 * Never larger than its input, with no added overhead: the verified items are disjoint spans
 * before the input's directory, each at least its local header (30 bytes and the same name) plus
 * its data long, which is exactly what it takes here; the input directory holds each record at 46
 * bytes plus its name or more, as here; and the input's end record is 22 bytes or more. So the
 * copy's size is at most the input's, which `verifyZipContainer` asserts as well.
 */
export function canonicalZip(items: readonly ZipItem[]): Uint8Array | undefined {
  const names = items.reduce((n, item) => n + item.entry.nameBytes.byteLength, 0);
  const data = items.reduce((n, item) => n + item.data.byteLength, 0);
  const localsBytes = items.length * LOCAL_BYTES + names + data;
  const directoryBytes = items.length * CENTRAL_BYTES + names;
  const total = localsBytes + directoryBytes + EOCD_BYTES;
  const tooLarge = items.some((item) => item.entry.declaredSize >= U32_MAX);
  if (tooLarge || items.length >= U16_MAX || total >= U32_MAX) return undefined;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  const offsets: number[] = [];
  let at = 0;
  for (const { entry, data: compressed } of items) {
    offsets.push(at);
    view.setUint32(at, LOCAL_SIGNATURE, true);
    writeCommon(view, at + 4, entry, compressed.byteLength);
    out.set(entry.nameBytes, at + LOCAL_BYTES);
    at += LOCAL_BYTES + entry.nameBytes.byteLength;
    out.set(compressed, at);
    at += compressed.byteLength;
  }
  for (const [i, { entry, data: compressed }] of items.entries()) {
    view.setUint32(at, CENTRAL_SIGNATURE, true);
    view.setUint16(at + 4, VERSION, true); // made by: MS-DOS, so no Unix mode bits
    writeCommon(view, at + 6, entry, compressed.byteLength);
    view.setUint32(at + 42, offsets[i] as number, true);
    out.set(entry.nameBytes, at + CENTRAL_BYTES);
    at += CENTRAL_BYTES + entry.nameBytes.byteLength;
  }
  view.setUint32(at, EOCD_SIGNATURE, true);
  view.setUint16(at + 8, items.length, true);
  view.setUint16(at + 10, items.length, true);
  view.setUint32(at + 12, directoryBytes, true);
  view.setUint32(at + 16, localsBytes, true);
  return out;
}

/**
 * The 26 bytes a local header (from its offset 4) and a central record (from its offset 6) share:
 * version needed, flags, method, time, date, CRC, both sizes and the name length. The extra field
 * length after them is left 0.
 */
function writeCommon(view: DataView, at: number, entry: ZipItem["entry"], compressed: number) {
  view.setUint16(at, VERSION, true);
  view.setUint16(at + 2, entry.flags & KEPT_FLAGS, true);
  view.setUint16(at + 4, entry.method, true);
  view.setUint16(at + 8, DOS_DATE, true);
  view.setUint32(at + 10, entry.crc32, true);
  view.setUint32(at + 14, compressed, true);
  view.setUint32(at + 18, entry.declaredSize, true);
  view.setUint16(at + 22, entry.nameBytes.byteLength, true);
}
