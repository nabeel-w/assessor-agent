import { STORED } from "#src/zip/inflate.ts";
import { U32_MAX, u64, zip64Fields } from "#src/zip/zip64.ts";

/** A zip local file header (APPNOTE 4.3.7): its signature and its size before the name. */
export const LOCAL_SIGNATURE = 0x04034b50;
export const LOCAL_BYTES = 30;

/** General-purpose flag bits (APPNOTE 4.4.4) the checks read. */
export const ENCRYPTED_FLAG = 0x0001;
/** Bit 3: the entry's CRC and sizes follow its data, in a data descriptor. */
export const DATA_DESCRIPTOR_FLAG = 0x0008;
/** Bit 11: the name is UTF-8. */
export const UTF8_FLAG = 0x0800;

/** A local file header as a streaming reader reads it, with where its name and data start. */
export interface LocalRecord {
  readonly flags: number;
  readonly method: number;
  readonly crc32: number;
  readonly compressedSize: number;
  readonly size: number;
  readonly nameEnd: number;
  readonly dataStart: number;
}

/**
 * The local header at `at`, read the way Java's `ZipInputStream` reads it: without flag bit 3,
 * a size of 0xFFFFFFFF sends it to the record's one Zip64 extra field for both sizes, as Info-ZIP
 * `-fz` and Python's `force_zip64` write them. Undefined if there is no local signature at `at`,
 * the header, name or extra field run past `limit`, or such a Zip64 field is missing or doubled.
 * With bit 3 the sizes are as written: they follow the data.
 */
export function readLocal(view: DataView, at: number, limit: number): LocalRecord | undefined {
  if (at < 0 || at + LOCAL_BYTES > limit || view.getUint32(at, true) !== LOCAL_SIGNATURE) {
    return undefined;
  }
  const nameEnd = at + LOCAL_BYTES + view.getUint16(at + 26, true);
  const dataStart = nameEnd + view.getUint16(at + 28, true);
  if (dataStart > limit) return undefined;
  const flags = view.getUint16(at + 6, true);
  let compressedSize = view.getUint32(at + 18, true);
  let size = view.getUint32(at + 22, true);
  if ((flags & DATA_DESCRIPTOR_FLAG) === 0 && (compressedSize === U32_MAX || size === U32_MAX)) {
    const fields = zip64Fields(view, nameEnd, dataStart);
    const field = fields[0];
    if (fields.length !== 1 || field === undefined || field.length < 16) return undefined;
    size = u64(view, field.at);
    compressedSize = u64(view, field.at + 8);
  }
  const record = { flags, method: view.getUint16(at + 8, true), compressedSize, size };
  return { ...record, crc32: view.getUint32(at + 14, true), nameEnd, dataStart };
}

/**
 * True for an unencrypted stored record whose compressed size differs from its uncompressed one,
 * which no honest writer writes (Go's streamed stored entries included). Java's `ZipInputStream`
 * steps over stored data by the uncompressed size, the walk (`unlistedLocals`) and other readers
 * by the compressed one, so the two would go on from different bytes, and one could find a record
 * there that the other never sees. An encrypted stored record is left alone: its data carries the
 * encryption header, so its sizes differ honestly, and Java refuses encrypted records outright.
 */
export const storedSizesDiffer = (record: {
  readonly flags: number;
  readonly method: number;
  readonly compressedSize: number;
  readonly size: number;
}) =>
  record.method === STORED &&
  (record.flags & ENCRYPTED_FLAG) === 0 &&
  record.compressedSize !== record.size;
