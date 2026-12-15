import { err, ok, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import type { ExpansionBudget } from "#src/tree/budget.ts";
import { readCentralDirectory, type ZipEntry } from "#src/zip/central-directory.ts";
import { DEFLATED, measureInflated, STORED } from "#src/zip/inflate.ts";

const LOCAL_SIGNATURE = 0x04034b50;
const LOCAL_BYTES = 30;
const ENCRYPTED_FLAG = 0x0001;

/** One entry of an opened zip, with its compressed data as its central record places it. */
export interface ZipItem {
  readonly entry: ZipEntry;
  /** The span it takes up in the file, from its local header to the end of its data. */
  readonly start: number;
  readonly end: number;
  readonly data: Uint8Array;
}

/** An entry with its local header and data, or undefined if they do not fit inside the file. */
function locate(bytes: Uint8Array, entry: ZipEntry): ZipItem | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = entry.localHeaderOffset;
  if (start + LOCAL_BYTES > bytes.byteLength) return undefined;
  if (view.getUint32(start, true) !== LOCAL_SIGNATURE) return undefined;
  const dataStart =
    start + LOCAL_BYTES + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
  const end = dataStart + entry.compressedSize;
  if (end > bytes.byteLength) return undefined;
  return { entry, start, end, data: bytes.subarray(dataStart, end) };
}

/** True if two entries share bytes: the trick behind overlapping-entry zip bombs. */
function overlaps(items: readonly ZipItem[]): boolean {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  return sorted.some((item, i) => i > 0 && item.start < (sorted[i - 1] as ZipItem).end);
}

/**
 * Opens a zip's central directory with every structural check, before anything is inflated: no
 * more entries than `maxEntries`, every entry's local header and data inside the file (the
 * central record's sizes are used throughout, never the local header's), and no two entries
 * sharing bytes, which is refused as a bomb.
 */
export function openZip(bytes: Uint8Array, budget: ExpansionBudget): Result<readonly ZipItem[]> {
  const directory = readCentralDirectory(bytes, budget.limits.maxEntries);
  if (!directory.ok) return directory;
  const items = directory.value.map((entry) => locate(bytes, entry));
  if (items.some((item) => item === undefined)) return err(PARSE_ERRORS.unreadable);
  if (overlaps(items as ZipItem[])) return err(PARSE_ERRORS.limit);
  return ok(items as ZipItem[]);
}

export const isDirectory = (entry: ZipEntry) => entry.nameBytes.at(-1) === 0x2f;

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
 * The zip check a zip-based document (DOCX, XLSX, PPTX) passes before its leaf parser sees the
 * bytes, with the same checks the zip walker applies to each entry it reads: `openZip`, then for
 * every entry `reserveEntry` and its real size, measured by inflating it up to its declared size
 * and no further. The leaf parser (JSZip under mammoth or hucre) does not stop at the declared
 * size, so an entry that would inflate past it is a broken limit; one that cannot be inflated
 * here (corrupt, encrypted, an unknown method) leaves the document unreadable.
 */
export function verifyZipContainer(bytes: Uint8Array, budget: ExpansionBudget): Result<void> {
  const opened = openZip(bytes, budget);
  if (!opened.ok) return opened;
  for (const item of opened.value) {
    if (!canInflate(item.entry)) return err(PARSE_ERRORS.unreadable);
    const reserved = reserveEntry(item, budget);
    if (!reserved.ok) return reserved;
    const failure = measureInflated(item.data, item.entry.method, item.entry.declaredSize);
    if (failure === "over") return err(PARSE_ERRORS.limit);
    if (failure === "corrupt") return err(PARSE_ERRORS.unreadable);
  }
  return ok(undefined);
}
