import type { ZipEntry } from "#src/zip/central-directory.ts";
import { decodeCp437 } from "#src/zip/cp437.ts";

const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The name as UTF-8, or as code page 437 when the UTF-8 flag is clear and it is not UTF-8. */
export function decodeEntryName(entry: ZipEntry): string | undefined {
  try {
    return UTF8_DECODER.decode(entry.nameBytes);
  } catch {
    return entry.utf8 ? undefined : decodeCp437(entry.nameBytes);
  }
}
