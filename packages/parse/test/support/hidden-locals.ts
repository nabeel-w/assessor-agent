import {
  centralRecord,
  deflated,
  descriptor,
  endRecord,
  localRecord,
  type Part,
  STREAMED,
  zip64Extra,
} from "./hostile-zip.ts";
import { concat } from "./zip-builder.ts";

/**
 * Zips whose directory lists only `visible.txt` (and what each says) while a streaming reader
 * (Java's `ZipInputStream`, which steps by local sizes, the real end of each deflate stream and
 * a stored entry's uncompressed size) also finds a hidden record: the shapes of the two #96
 * reviews, at their sizes, and one more with a streamed entry. Java 21 lists the hidden record in
 * each. Synthetic data only.
 */

const encoder = new TextEncoder();
const HELLO = encoder.encode("hello");
const MZ = concat([encoder.encode("MZ"), new Uint8Array(30).fill(0x90)]);
const STORED = { method: 0 } as const;

/**
 * A stored entry holding `data`, whose uncompressed size and CRC are those of `read`, the bytes
 * Java's `ZipInputStream` reads as its content: it reads as many as the uncompressed size says.
 */
const stored = (name: string, data: Uint8Array, read = data): Part => ({
  name,
  data,
  size: read.byteLength,
  crc: Bun.hash.crc32(read),
});
const hiddenRecord = (name: string) => localRecord(stored(name, MZ), STORED);
const visible = (name = "visible.txt") => deflated([[name, "hello world".repeat(10)]])[0] as Part;

/** `body`, local records laid out by hand, with a directory of `records` after it. */
function withDirectory(body: Uint8Array, records: readonly Uint8Array[]): Uint8Array {
  const directory = concat(records);
  const end = endRecord(records.length, directory.byteLength, body.byteLength);
  return concat([body, directory, end]);
}

/**
 * A stored entry whose local sizes stop after "hello" and whose central sizes run on over a
 * hidden record: the reader steps by the local size and lands on it.
 */
export function insideSpan(): Uint8Array {
  const listed = stored("visible.txt", concat([HELLO, hiddenRecord("hidden.exe")]));
  const local = { crc: Bun.hash.crc32(HELLO), compressedSize: 5, size: 5 };
  const body = localRecord(listed, { ...STORED, local });
  return withDirectory(body, [centralRecord(listed, 0, STORED)]);
}

/**
 * A deflated entry whose local size is its stream's real length and whose central size runs on
 * past the stream's end, over a hidden record.
 */
export function deflateTail(): Uint8Array {
  const part = visible();
  const tail = hiddenRecord("hidden3.exe");
  const compressedSize = part.data.byteLength + tail.byteLength;
  return withDirectory(concat([localRecord(part), tail]), [
    centralRecord(part, 0, { compressedSize }),
  ]);
}

/**
 * An unlisted record at offset 0 whose data runs over the listed entry at 100 and ends at 200,
 * inside the gap after it but not at its start, where a hidden record sits.
 */
export function skipOver(): Uint8Array {
  const listed = stored("visible.txt", HELLO);
  const at = 100;
  const header = 30 + "h1.txt".length;
  const covered = new Uint8Array(200 - header);
  covered.set(localRecord(listed, STORED), at - header);
  const body = concat([
    localRecord(stored("h1.txt", covered), STORED),
    hiddenRecord("hidden2.exe"),
  ]);
  return withDirectory(body, [centralRecord(listed, at, STORED)]);
}

/**
 * A streamed entry (flag bit 3) whose deflate stream ends early, inside its central span, and is
 * followed there by a data descriptor that matches it and a hidden record: the reader inflates to
 * the stream's real end, reads that descriptor and lands on the record. It does so whatever the
 * entry is, a folder (`name` ending in a slash) included.
 */
export function streamedTail(name?: string): Uint8Array {
  const part = visible(name);
  const inside = concat([part.data, descriptor(part), hiddenRecord("hidden4.exe")]);
  const listed = { ...part, data: inside };
  const body = concat([localRecord(listed, { flags: 8, local: STREAMED }), descriptor(listed)]);
  return withDirectory(body, [centralRecord(listed, 0, { flags: 8 })]);
}

/** `junk` bytes between the listed entry and the directory, where a reader looks for a record. */
export function junkAfterEntry(junk: Uint8Array): Uint8Array {
  const part = visible();
  return withDirectory(concat([localRecord(part), junk]), [centralRecord(part, 0)]);
}

/**
 * A stored entry whose local sizes are 0xFFFFFFFF, with both in a local Zip64 field, as Info-ZIP
 * `-fz` and Python's `force_zip64` write them: `compressedSize` there, honest unless given.
 */
export function localZip64(compressedSize = HELLO.byteLength): Uint8Array {
  const listed = stored("visible.txt", HELLO);
  const local = { crc: listed.crc, compressedSize: 0xffffffff, size: 0xffffffff };
  const localExtra = zip64Extra([listed.size, compressedSize]);
  const body = localRecord(listed, { ...STORED, local, localExtra });
  return withDirectory(body, [centralRecord(listed, 0, STORED)]);
}

const TGT = encoder.encode("tgt");
const AB = encoder.encode("ab");

/** A listed stored entry, "hello" then a hidden record, whose uncompressed size stops at "hello". */
export function storedCsizeOverSize(): Uint8Array {
  const listed = stored("visible.txt", concat([HELLO, hiddenRecord("hidden.exe")]), HELLO);
  return withDirectory(localRecord(listed, STORED), [centralRecord(listed, 0, STORED)]);
}

/**
 * A listed stored entry, "hello", whose uncompressed size runs on through the next entry's
 * header into its data, where a hidden record sits: Java reads those bytes as its content.
 */
export function storedSizeOverCsize(): Uint8Array {
  const next = stored("b.txt", concat([new Uint8Array(7).fill(0x41), hiddenRecord("hidden.exe")]));
  const nextRecord = localRecord(next, STORED);
  const read = concat([HELLO, nextRecord]).subarray(0, 30 + "b.txt".length + 7 + HELLO.byteLength);
  const listed = stored("visible.txt", HELLO, read);
  const first = localRecord(listed, STORED);
  return withDirectory(concat([first, nextRecord]), [
    centralRecord(listed, 0, STORED),
    centralRecord(next, first.byteLength, STORED),
  ]);
}

/** A stored folder of uncompressed size 0 whose compressed bytes are a hidden record. */
export function folderCsize(): Uint8Array {
  const folder = stored("dir/", hiddenRecord("hidden.exe"), new Uint8Array(0));
  const first = localRecord(folder, STORED);
  const listed = stored("visible.txt", HELLO);
  return withDirectory(concat([first, localRecord(listed, STORED)]), [
    centralRecord(folder, 0, STORED),
    centralRecord(listed, first.byteLength, STORED),
  ]);
}

/** A stored link, "tgt" then a hidden record, whose uncompressed size stops at "tgt". */
export function linkCsize(): Uint8Array {
  const link = stored("lnk", concat([TGT, hiddenRecord("hidden.exe")]), TGT);
  const central = centralRecord(link, 0, { ...STORED, unixMode: 0o120777 });
  return withDirectory(localRecord(link, STORED), [central]);
}

/** An unlisted stored record, "ab" then a hidden record, whose uncompressed size stops at "ab". */
export function unlistedStored(): Uint8Array {
  const unlisted = localRecord(
    stored("u.txt", concat([AB, hiddenRecord("hidden.exe")]), AB),
    STORED,
  );
  const listed = stored("visible.txt", HELLO);
  return withDirectory(concat([unlisted, localRecord(listed, STORED)]), [
    centralRecord(listed, unlisted.byteLength, STORED),
  ]);
}

/**
 * A stored entry written the way Go streams one: flag bit 3, local sizes and CRC 0, the data, a
 * data descriptor. Honest unless `read` (what its uncompressed size and CRC describe) is given.
 */
export function storedStreamed(read?: Uint8Array): Uint8Array {
  const listed = stored("visible.txt", HELLO, read);
  const record = localRecord(listed, { ...STORED, flags: 8, local: STREAMED });
  return withDirectory(concat([record, descriptor(listed)]), [
    centralRecord(listed, 0, { ...STORED, flags: 8 }),
  ]);
}

/** The stored shapes of the second #96 review, by the file names it gave them. */
export const STORED_SIZE_SHAPES = {
  "stored-csize-gt-size": storedCsizeOverSize,
  "stored-size-gt-csize": storedSizeOverCsize,
  "folder-csize": folderCsize,
  "link-csize": linkCsize,
  "unlisted-stored": unlistedStored,
} as const;
