import { err, ok, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import type { ExpansionBudget } from "#src/tree/budget.ts";
import { canonicalZip } from "#src/zip/canonical.ts";
import { readCentralDirectory, type ZipEntry } from "#src/zip/central-directory.ts";
import { DEFLATED, type InflateFailure, measureInflated, STORED } from "#src/zip/inflate.ts";
import {
  DATA_DESCRIPTOR_FLAG,
  ENCRYPTED_FLAG,
  LOCAL_BYTES,
  type LocalRecord,
  readLocal,
  storedSizesDiffer,
  UTF8_FLAG,
} from "#src/zip/local-header.ts";
import { unlistedLocals } from "#src/zip/unlisted.ts";

/** One entry of an opened zip, with its compressed data as its central record places it. */
export interface ZipItem {
  readonly entry: ZipEntry;
  /** The span it takes up in the file, from its local header to the end of its data. */
  readonly start: number;
  readonly end: number;
  readonly data: Uint8Array;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.byteLength === b.byteLength && a.every((byte, i) => byte === b[i]);

/**
 * The flag bits a local header must share with its central record: encryption and bit 3 (sizes
 * after the data), which decide how a streaming reader reads the entry's data, and, for a name
 * with a byte past ASCII, the UTF-8 flag, which decides how it reads the name. The other bits
 * (deflate options, the rest) are left to the writer: nothing reads them from the local header.
 */
const agreedFlags = (entry: ZipEntry) =>
  ENCRYPTED_FLAG | DATA_DESCRIPTOR_FLAG | (entry.nameBytes.some((b) => b > 0x7f) ? UTF8_FLAG : 0);

/**
 * True if the local header `local` at `start` describes the entry its central record does, as
 * every honest writer makes it: the same name bytes and method, and the flags in `agreedFlags`.
 * Without flag bit 3, the local CRC and both sizes (through a local Zip64 field) must be the
 * central ones too: a streaming reader (Java's `ZipInputStream`) steps to the next record by the
 * local size, so a local size short of the central one would have it find a record inside an
 * entry's data that the directory does not list. An entry whose sizes follow its data (bit 3)
 * and whose central record says it holds no compressed bytes must be stored and say the same in
 * its local header: a reader that takes the local header's sizes (hucre) would otherwise inflate
 * data the central record hides. A stored entry's two sizes must be equal (`storedSizesDiffer`),
 * folders and links included, with or without bit 3.
 */
function localAgrees(bytes: Uint8Array, local: LocalRecord, start: number, entry: ZipEntry) {
  if (((local.flags ^ entry.flags) & agreedFlags(entry)) !== 0) return false;
  if (storedSizesDiffer({ ...entry, size: entry.declaredSize })) return false;
  const name = bytes.subarray(start + LOCAL_BYTES, local.nameEnd);
  if (local.method !== entry.method || !sameBytes(name, entry.nameBytes)) return false;
  if ((entry.flags & DATA_DESCRIPTOR_FLAG) === 0) {
    const sizes =
      local.compressedSize === entry.compressedSize && local.size === entry.declaredSize;
    return sizes && local.crc32 === entry.crc32;
  }
  if (entry.compressedSize !== 0) return true;
  return entry.method === STORED && local.compressedSize === 0 && local.size === 0;
}

/**
 * An entry with its local header and data, or undefined if they do not lie before the central
 * directory or the local header does not agree with the central record.
 */
function locate(bytes: Uint8Array, entry: ZipEntry, directoryAt: number): ZipItem | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = entry.localHeaderOffset;
  const local = readLocal(view, start, directoryAt);
  if (local === undefined || !localAgrees(bytes, local, start, entry)) return undefined;
  const end = local.dataStart + entry.compressedSize;
  if (end > directoryAt) return undefined;
  return { entry, start, end, data: bytes.subarray(local.dataStart, end) };
}

/** True if two entries share bytes: the trick behind overlapping-entry zip bombs. */
function overlaps(items: readonly ZipItem[]): boolean {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  return sorted.some((item, i) => i > 0 && item.start < (sorted[i - 1] as ZipItem).end);
}

/** A zip after `openZip`: its listed entries, and the local records its directory leaves out. */
export interface OpenedZip {
  readonly items: readonly ZipItem[];
  /** The names of local records the directory does not list (`unlistedLocals`): never read. */
  readonly unlisted: readonly (string | undefined)[];
}

/**
 * Opens a zip's central directory with every structural check, before anything is inflated: no
 * more entries than `maxEntries`, one end record with the directory right before it, every
 * entry's local header and data before the directory and agreeing with its central record (whose
 * sizes are used throughout; without flag bit 3 the local header must repeat them), and no two
 * entries sharing bytes, which is refused as a bomb. Then a streaming reader's walk from the
 * first byte (`unlistedLocals`) must land on every entry in turn and on the directory: local
 * records the directory does not list come back by name, to record, and a layout the walk cannot
 * account for is unreadable.
 */
export function openZip(bytes: Uint8Array, budget: ExpansionBudget): Result<OpenedZip> {
  const directory = readCentralDirectory(bytes, budget.limits.maxEntries);
  if (!directory.ok) return directory;
  const { entries, offset } = directory.value;
  const located = entries.map((entry) => locate(bytes, entry, offset));
  if (located.some((item) => item === undefined)) return err(PARSE_ERRORS.unreadable);
  const items = located as ZipItem[];
  if (overlaps(items)) return err(PARSE_ERRORS.limit);
  const unlisted = unlistedLocals(bytes, items, offset, budget.limits.maxEntries);
  return unlisted.ok ? ok({ items, unlisted: unlisted.value }) : unlisted;
}

/** True for an entry stored or deflated without encryption, the only kinds that are inflated. */
export const canInflate = (entry: ZipEntry) =>
  (entry.flags & ENCRYPTED_FLAG) === 0 && (entry.method === STORED || entry.method === DEFLATED);

/**
 * Reserves what one entry declares it inflates to, before it is inflated: within the per-file
 * size, within 100:1 of its compressed size (or the file's one grace), and within what is left of
 * the tree's uncompressed total and whole-file ratio. A limit error otherwise.
 */
export function reserveEntry(item: ZipItem, budget: ExpansionBudget): Result<void> {
  const size = item.entry.declaredSize;
  const fits =
    size <= budget.limits.maxFileBytes &&
    budget.takeEntryRatio(size, item.data.byteLength) &&
    budget.takeBytes(size);
  return fits ? ok(undefined) : err(PARSE_ERRORS.limit);
}

/**
 * True for an entry whose deflate stream decides where a streaming reader (Java's
 * `ZipInputStream`) goes next: deflated, not encrypted, with its sizes after its data (flag bit
 * 3). Such a reader inflates it to the stream's real end and reads its data descriptor there, so
 * the stream must end exactly at the entry's span (`unlistedLocals`): one that cannot be
 * measured leaves the whole zip unreadable, whether or not the entry is read. Without bit 3 the
 * reader steps by the local size, which `openZip` has made the central one.
 */
export const streamsDeflate = (entry: ZipEntry) =>
  entry.method === DEFLATED &&
  (entry.flags & (ENCRYPTED_FLAG | DATA_DESCRIPTOR_FLAG)) === DATA_DESCRIPTOR_FLAG;

/** The error for an entry that does not inflate to its declared size: `over` is a broken limit. */
export const inflateError = (failure: InflateFailure): Result<never> =>
  err(failure === "over" ? PARSE_ERRORS.limit : PARSE_ERRORS.unreadable);

/**
 * Reserves one entry (`reserveEntry`) and measures it by inflating it up to its declared size and
 * no further, keeping nothing: an error unless it inflates to exactly that size, its deflate
 * stream ending on its last byte.
 */
export function measureEntry(item: ZipItem, budget: ExpansionBudget): Result<void> {
  const reserved = reserveEntry(item, budget);
  if (!reserved.ok) return reserved;
  const failure = measureInflated(item.data, item.entry.method, item.entry.declaredSize);
  return failure === undefined ? ok(undefined) : inflateError(failure);
}

/** A zip-based document after `verifyZipContainer`: the only bytes its leaf parser is given. */
export interface VerifiedZip {
  /** The canonical copy (`canonicalZip`) of what was verified. */
  readonly bytes: Uint8Array;
  readonly entries: readonly ZipEntry[];
  /** Local records the directory does not list, left out of the copy: never read. */
  readonly unlisted: readonly (string | undefined)[];
}

/** True if two records name the same bytes, which readers resolve differently (first, last). */
function hasDuplicateNames(items: readonly ZipItem[]): boolean {
  const names = new Set(items.map((item) => Buffer.from(item.entry.nameBytes).toString("latin1")));
  return names.size !== items.length;
}

/**
 * The zip check a zip-based document (DOCX, XLSX, PPTX) passes before its leaf parser sees it,
 * with the same checks the zip walker applies to each entry it reads: `openZip`, no two records
 * with one name, then for every entry `reserveEntry` and its real size, measured by inflating it
 * up to its declared size and no further. The leaf parser (JSZip under mammoth, hucre) does not
 * stop at the declared size, so an entry that would inflate past it is a broken limit; one that
 * cannot be inflated here (corrupt, encrypted, an unknown method) leaves the document unreadable.
 *
 * What passes comes back as a canonical copy built from the verified records alone, and the leaf
 * is given only that copy: a leaf's zip reader cannot then find a directory, header or size the
 * check did not read, however it resolves the layouts the check refuses. The copy is never
 * larger than the input (see `canonicalZip`).
 */
export function verifyZipContainer(
  bytes: Uint8Array,
  budget: ExpansionBudget,
): Result<VerifiedZip> {
  const opened = openZip(bytes, budget);
  if (!opened.ok) return opened;
  const { items, unlisted } = opened.value;
  if (hasDuplicateNames(items)) return err(PARSE_ERRORS.unreadable);
  for (const item of items) {
    if (!canInflate(item.entry)) return err(PARSE_ERRORS.unreadable);
    const measured = measureEntry(item, budget);
    if (!measured.ok) return measured;
  }
  const canonical = canonicalZip(items);
  if (canonical === undefined || canonical.byteLength > bytes.byteLength) {
    return err(PARSE_ERRORS.limit);
  }
  return ok({ bytes: canonical, entries: items.map((item) => item.entry), unlisted });
}
