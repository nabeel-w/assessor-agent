import { err, ok, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import { UTF8_FLAG } from "#src/zip/local-header.ts";

/** One file record of a zip's central directory. Sizes are declared, so never trusted alone. */
export interface ZipEntry {
  /** The raw name bytes and whether the UTF-8 flag (bit 11) was set. */
  readonly nameBytes: Uint8Array;
  readonly utf8: boolean;
  readonly flags: number;
  readonly method: number;
  readonly crc32: number;
  readonly compressedSize: number;
  readonly declaredSize: number;
  readonly localHeaderOffset: number;
  /** Unix mode bits (the high half of the external attributes) when made on Unix, else 0. */
  readonly unixMode: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const EOCD_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const CENTRAL_BYTES = 46;
const ZIP64_EXTRA_ID = 0x0001;
const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;
const UNIX_HOST = 3;

interface Directory {
  readonly count: number;
  readonly offset: number;
  readonly size: number;
}

/** A zip's central directory: its records in order, and where it starts in the file. */
export interface CentralDirectory {
  readonly entries: readonly ZipEntry[];
  readonly offset: number;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/**
 * A 64-bit field as a number. One past 2^53 is beyond any count, size or offset a file under the
 * limits can hold, so it reads as Infinity: past every limit, never rounded down to fit one.
 */
function u64(data: DataView, at: number): number {
  const value = data.getBigUint64(at, true);
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : Number.POSITIVE_INFINITY;
}

/**
 * The end-of-central-directory record: the last end-record signature in the file, which must
 * have its comment inside the file. Zip readers search back from the end and differ on what they
 * take (the last signature, the last whose comment fits), so a second signature after the one
 * used, as in another record hidden in its comment, would have each read a different directory
 * from the same bytes. Signatures before it are not refused: a zip stored uncompressed inside
 * another puts its own end record there.
 */
function findEocd(data: DataView): number | undefined {
  const lowest = Math.max(0, data.byteLength - EOCD_BYTES - MAX_COMMENT_BYTES);
  for (let at = data.byteLength - EOCD_BYTES; at >= lowest; at--) {
    if (data.getUint32(at, true) !== EOCD_SIGNATURE) continue;
    return at + EOCD_BYTES + data.getUint16(at + 20, true) <= data.byteLength ? at : undefined;
  }
  return undefined;
}

/**
 * The Zip64 end record's count, size and offset, through the locator just before the EOCD. The
 * record must run straight into the locator, and the directory straight into the record.
 */
function zip64Directory(data: DataView, eocd: number): Directory | undefined {
  const locator = eocd - ZIP64_LOCATOR_BYTES;
  if (locator < 0 || data.getUint32(locator, true) !== ZIP64_LOCATOR_SIGNATURE) return undefined;
  const record = u64(data, locator + 8);
  if (record + 56 > locator) return undefined;
  if (data.getUint32(record, true) !== ZIP64_EOCD_SIGNATURE) return undefined;
  if (record + 12 + u64(data, record + 4) !== locator) return undefined;
  const directory = {
    count: u64(data, record + 32),
    size: u64(data, record + 40),
    offset: u64(data, record + 48),
  };
  return directory.offset + directory.size === record ? directory : undefined;
}

/**
 * The directory the end record points at, which must end exactly where the end record (or the
 * Zip64 end record) starts: a reader such as JSZip takes bytes between the two for data put in
 * front of the archive, shifts every offset by their length and reads another directory there.
 */
function readDirectory(data: DataView): Directory | undefined {
  const eocd = findEocd(data);
  if (eocd === undefined) return undefined;
  if (data.getUint16(eocd + 4, true) !== 0 || data.getUint16(eocd + 6, true) !== 0) {
    return undefined; // multi-disk archives are not supported
  }
  const count = data.getUint16(eocd + 10, true);
  const size = data.getUint32(eocd + 12, true);
  const offset = data.getUint32(eocd + 16, true);
  if (count === U16_MAX || size === U32_MAX || offset === U32_MAX) {
    const zip64 = zip64Directory(data, eocd);
    if (zip64 !== undefined) return zip64;
    // Without a Zip64 record the 16-bit count is taken at its word, so 0xFFFF is over the limit.
    if (count !== U16_MAX) return undefined;
  }
  if (offset + size === eocd) return { count, size, offset };
  // A writer may add Zip64 end records it did not need; they must then agree with the EOCD.
  const zip64 = zip64Directory(data, eocd);
  const agrees = zip64?.count === count && zip64.size === size && zip64.offset === offset;
  return agrees ? zip64 : undefined;
}

/** Where each Zip64 extra field (id 0x0001) of one record starts, and how long it is. */
function zip64Fields(data: DataView, extraStart: number, extraEnd: number) {
  const fields: { at: number; length: number }[] = [];
  for (let at = extraStart; at + 4 <= extraEnd; ) {
    const length = data.getUint16(at + 2, true);
    if (at + 4 + length > extraEnd) break;
    if (data.getUint16(at, true) === ZIP64_EXTRA_ID) fields.push({ at: at + 4, length });
    at += 4 + length;
  }
  return fields;
}

/**
 * Applies the Zip64 extra field: each 0xFFFFFFFF field is replaced, in the spec's order. A record
 * with two Zip64 fields is refused: readers differ on which one they take (the first, the last).
 */
function applyZip64(
  data: DataView,
  extraStart: number,
  extraEnd: number,
  sizes: { declaredSize: number; compressedSize: number; localHeaderOffset: number },
): boolean {
  const fields = zip64Fields(data, extraStart, extraEnd);
  if (fields.length > 1) return false;
  const wanted = (["declaredSize", "compressedSize", "localHeaderOffset"] as const).filter(
    (key) => sizes[key] === U32_MAX,
  );
  if (wanted.length === 0) return true;
  const field = fields[0];
  if (field === undefined || field.length < wanted.length * 8) return false;
  for (const [i, key] of wanted.entries()) sizes[key] = u64(data, field.at + i * 8);
  return true;
}

function readEntry(data: DataView, bytes: Uint8Array, at: number, end: number) {
  if (at + CENTRAL_BYTES > end || data.getUint32(at, true) !== CENTRAL_SIGNATURE) return undefined;
  const nameLength = data.getUint16(at + 28, true);
  const extraLength = data.getUint16(at + 30, true);
  const next = at + CENTRAL_BYTES + nameLength + extraLength + data.getUint16(at + 32, true);
  if (next > end) return undefined;
  const flags = data.getUint16(at + 8, true);
  const sizes = {
    compressedSize: data.getUint32(at + 20, true),
    declaredSize: data.getUint32(at + 24, true),
    localHeaderOffset: data.getUint32(at + 42, true),
  };
  const nameEnd = at + CENTRAL_BYTES + nameLength;
  if (!applyZip64(data, nameEnd, nameEnd + extraLength, sizes)) return undefined;
  const entry: ZipEntry = {
    nameBytes: bytes.subarray(at + CENTRAL_BYTES, nameEnd),
    utf8: (flags & UTF8_FLAG) !== 0,
    flags,
    method: data.getUint16(at + 10, true),
    crc32: data.getUint32(at + 16, true),
    ...sizes,
    unixMode: data.getUint8(at + 5) === UNIX_HOST ? data.getUint32(at + 38, true) >>> 16 : 0,
  };
  return { entry, next };
}

/**
 * Reads a zip's central directory without inflating anything. Refuses an archive that declares
 * more entries than `maxEntries` before reading a single record, as a broken limit, and any
 * directory that does not fit the file, does not end where its end record starts, or holds a
 * different number of records than declared.
 */
export function readCentralDirectory(
  bytes: Uint8Array,
  maxEntries: number,
): Result<CentralDirectory> {
  if (bytes.byteLength < EOCD_BYTES) return err(PARSE_ERRORS.unreadable);
  const data = view(bytes);
  const directory = readDirectory(data);
  if (directory === undefined) return err(PARSE_ERRORS.unreadable);
  if (directory.count > maxEntries) return err(PARSE_ERRORS.limit);
  const end = directory.offset + directory.size;
  if (end > bytes.byteLength) return err(PARSE_ERRORS.unreadable);
  const entries: ZipEntry[] = [];
  let at = directory.offset;
  while (entries.length < directory.count) {
    const read = readEntry(data, bytes, at, end);
    if (read === undefined) return err(PARSE_ERRORS.unreadable);
    entries.push(read.entry);
    at = read.next;
  }
  return at === end ? ok({ entries, offset: directory.offset }) : err(PARSE_ERRORS.unreadable);
}
