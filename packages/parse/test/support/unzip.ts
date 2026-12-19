import { readCentralDirectory } from "#src/zip/central-directory.ts";
import { inflateExactly } from "#src/zip/inflate.ts";
import { readLocal } from "#src/zip/local-header.ts";
import { decodeEntryName, isDirectory } from "#src/zip/names.ts";

/** One file inside a zip, as `unzipEntries` reads it. */
export interface UnzippedEntry {
  readonly name: string;
  readonly data: Uint8Array;
}

const MAX_TEST_ENTRIES = 10_000;

/**
 * Every file in a trusted zip that a test wrote, with the parser's own reader, so a test can look
 * inside a DOCX, XLSX or zip it built (the evaluation pack's synthetic-data checks, #125). Throws
 * on anything it cannot read: never point it at untrusted input, which the zip parser handles.
 */
export function unzipEntries(bytes: Uint8Array): UnzippedEntry[] {
  const directory = readCentralDirectory(bytes, MAX_TEST_ENTRIES);
  if (!directory.ok) throw new Error(directory.error.message);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return directory.value.entries
    .filter((entry) => !isDirectory(entry))
    .map((entry) => {
      const name = decodeEntryName(entry);
      const local = readLocal(view, entry.localHeaderOffset, bytes.byteLength);
      if (name === undefined || local === undefined) throw new Error("unreadable zip entry");
      const compressed = bytes.subarray(local.dataStart, local.dataStart + entry.compressedSize);
      const data = inflateExactly(compressed, entry.method, entry.declaredSize);
      if (typeof data === "string") throw new Error(`zip entry ${name} is ${data}`);
      return { name, data };
    });
}
