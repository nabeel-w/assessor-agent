import { err, ok, type ParseLimits } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import { mediaTypeForName } from "#src/media-types.ts";
import type { ContainerParser } from "#src/tree/context.ts";
import { isSafeEntryName } from "#src/tree/entry-name.ts";
import { readCentralDirectory, type ZipEntry } from "#src/zip/central-directory.ts";
import { DEFLATED, inflateExactly, STORED } from "#src/zip/inflate.ts";

const LOCAL_SIGNATURE = 0x04034b50;
const LOCAL_BYTES = 30;
const ENCRYPTED_FLAG = 0x0001;
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const LEGACY_DECODER = new TextDecoder("windows-1252");
const FILE_TYPE_MASK = 0o170000;
const SYMLINK = 0o120000;

/**
 * Below this size an entry or archive is not held to the compression ratio: tiny, highly
 * repetitive files (a page of blank cells) pass 100:1 without being bombs. The total
 * uncompressed and entry caps still apply to them.
 */
export const RATIO_GRACE_BYTES = 1024 * 1024;

const ratioCap = (compressed: number, limits: ParseLimits) =>
  compressed * limits.maxCompressionRatio + RATIO_GRACE_BYTES;

/** The name as UTF-8, or as Windows-1252 when the UTF-8 flag is clear and it is not UTF-8. */
function decodeName(entry: ZipEntry): string | undefined {
  try {
    return UTF8_DECODER.decode(entry.nameBytes);
  } catch {
    return entry.utf8 ? undefined : LEGACY_DECODER.decode(entry.nameBytes);
  }
}

/** Where each entry's compressed data lies, after its local header. */
interface Span {
  readonly start: number;
  readonly dataStart: number;
  readonly end: number;
}

function locate(bytes: Uint8Array, entry: ZipEntry): Span | undefined {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = entry.localHeaderOffset;
  if (start + LOCAL_BYTES > bytes.byteLength) return undefined;
  if (data.getUint32(start, true) !== LOCAL_SIGNATURE) return undefined;
  const dataStart =
    start + LOCAL_BYTES + data.getUint16(start + 26, true) + data.getUint16(start + 28, true);
  const end = dataStart + entry.compressedSize;
  return end <= bytes.byteLength ? { start, dataStart, end } : undefined;
}

/** True if two entries share bytes: the trick behind overlapping-entry zip bombs. */
function overlaps(spans: readonly Span[]): boolean {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  return sorted.some((span, i) => i > 0 && span.start < (sorted[i - 1] as Span).end);
}

const isDirectory = (entry: ZipEntry) => entry.nameBytes.at(-1) === 0x2f;

const isReadable = (entry: ZipEntry) =>
  (entry.flags & ENCRYPTED_FLAG) === 0 &&
  (entry.method === STORED || entry.method === DEFLATED) &&
  (entry.unixMode & FILE_TYPE_MASK) !== SYMLINK;

/**
 * The zip container (fflate inflates). Every cap holds before and while inflating: the entry
 * count before any entry is read; each entry's declared size against the per-file size, its
 * compression ratio, the archive's ratio and the tree's uncompressed total before it is
 * inflated; and the declared size itself while inflating, which stops at it. Entries that
 * overlap are refused as a bomb. Folders are skipped; unsafe names, encrypted entries, links
 * and unknown methods are recorded without being read.
 */
export const parseZip: ContainerParser = async (bytes, ctx) => {
  const limits = ctx.budget.limits;
  const directory = readCentralDirectory(bytes, limits.maxEntries);
  if (!directory.ok) return directory;
  const files = directory.value.filter((entry) => !isDirectory(entry));
  const spans = files.map((entry) => locate(bytes, entry));
  if (spans.some((span) => span === undefined)) return err(PARSE_ERRORS.unreadable);
  if (overlaps(spans as Span[])) return err(PARSE_ERRORS.limit);

  let archiveRoom = ratioCap(bytes.byteLength, limits);
  for (const [i, entry] of files.entries()) {
    const name = decodeName(entry);
    if (!isSafeEntryName(name) || !isReadable(entry)) {
      const recorded = ctx.recordUnread(name, "unsupported");
      if (!recorded.ok) return recorded;
      continue;
    }
    const size = entry.declaredSize;
    const entryCap = Math.min(limits.maxFileBytes, ratioCap(entry.compressedSize, limits));
    if (size > entryCap || size > archiveRoom || !ctx.budget.takeBytes(size)) {
      return err(PARSE_ERRORS.limit);
    }
    archiveRoom -= size;
    const span = spans[i] as Span;
    const data = inflateExactly(bytes.subarray(span.dataStart, span.end), entry.method, size);
    const added =
      data === undefined
        ? ctx.recordUnread(name, "failed")
        : await ctx.addChild({ name, bytes: data, declaredMediaType: mediaTypeForName(name) });
    if (!added.ok) return added;
  }
  return ok([]);
};
