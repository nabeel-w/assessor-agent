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
 * Zips whose directory lists only `visible.txt` while a streaming reader (Java's
 * `ZipInputStream`, which steps by local sizes and the real end of each deflate stream) also
 * finds a hidden record: the three shapes of the #96 review, at its sizes, and one more with a
 * streamed entry. Java 21 lists the hidden record in each. Synthetic data only.
 */

const encoder = new TextEncoder();
const HELLO = encoder.encode("hello");
const MZ = concat([encoder.encode("MZ"), new Uint8Array(30).fill(0x90)]);
const STORED = { method: 0 } as const;

const stored = (name: string, data: Uint8Array): Part => ({
  name,
  data,
  size: data.byteLength,
  crc: Bun.hash.crc32(data),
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
