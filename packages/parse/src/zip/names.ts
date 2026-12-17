import type { ZipEntry } from "#src/zip/central-directory.ts";
import { decodeCp437 } from "#src/zip/cp437.ts";

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** A zip record's name: its raw bytes and whether the UTF-8 flag (bit 11) was set. */
type NamedRecord = Pick<ZipEntry, "nameBytes" | "utf8">;

/** True for a folder: a name ending in `/`. */
export const isDirectory = (record: NamedRecord) => record.nameBytes.at(-1) === 0x2f;

/** The name as UTF-8, or as code page 437 when the UTF-8 flag is clear and it is not UTF-8. */
export function decodeEntryName(entry: NamedRecord): string | undefined {
  try {
    return UTF8_DECODER.decode(entry.nameBytes);
  } catch {
    return entry.utf8 ? undefined : decodeCp437(entry.nameBytes);
  }
}
