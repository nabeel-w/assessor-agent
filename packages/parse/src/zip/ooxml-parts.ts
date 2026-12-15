import type { MediaType } from "@aa/core";
import { MEDIA } from "#src/media-types.ts";
import type { ZipEntry } from "#src/zip/central-directory.ts";
import { decodeEntryName } from "#src/zip/names.ts";
import { isDirectory } from "#src/zip/verify.ts";

/** Where the parts of every OOXML package live, besides `[Content_Types].xml`. */
const SHARED_ROOTS = ["_rels/", "docProps/", "customXml/"];

/** The folder that holds each zip-based document type's own parts. */
const MAIN_ROOT: ReadonlyMap<MediaType, string> = new Map([
  [MEDIA.docx, "word/"],
  [MEDIA.xlsx, "xl/"],
  [MEDIA.pptx, "ppt/"],
]);

/**
 * The names of a zip-based document's entries that lie outside its package folders: files a leaf
 * parser never reads (`payload.exe` beside `word/document.xml`), which go in the inventory unread
 * so a zip cannot hide them by passing for a document. Folders are left out; a name that cannot
 * be decoded comes back undefined and is recorded as refused. Parts inside the package folders,
 * embedded objects included, are the leaf parser's to read.
 */
export function foreignParts(
  mediaType: MediaType,
  entries: readonly ZipEntry[],
): (string | undefined)[] {
  const roots = [...SHARED_ROOTS, MAIN_ROOT.get(mediaType) ?? ""].filter((root) => root !== "");
  const inPackage = (name: string) =>
    name === "[Content_Types].xml" || roots.some((root) => name.startsWith(root));
  return entries
    .filter((entry) => !isDirectory(entry))
    .map(decodeEntryName)
    .filter((name) => name === undefined || !inPackage(name));
}
