import type { MediaType } from "@aa/core";
import { ZIP_DOCUMENTS } from "#src/media-types.ts";
import type { ZipEntry } from "#src/zip/central-directory.ts";
import { decodeEntryName, isDirectory } from "#src/zip/names.ts";

/**
 * Where the parts every OOXML package may hold live, besides `[Content_Types].xml`: package and
 * part relationships, document properties and custom XML data. Folders other tools add
 * (`[trash]/`, `customUI/`) stay outside: no leaf reads them, so they are listed.
 */
const SHARED_ROOTS = ["_rels/", "docProps/", "customXml/"];

/**
 * Parts Office writes in folders of their own, matched by name rather than by folder, so that no
 * other file can pass for one: the sensitivity label on every labelled document, and a digital
 * signature's origin part, signatures and their relationships. OPC part names compare without
 * regard to case, so neither do these.
 */
const SHARED_PARTS = [
  /^docMetadata\/LabelInfo\.xml$/i,
  /^_xmlsignatures\/(?:[^/]+\.(?:sigs|xml)|_rels\/[^/]+\.rels)$/i,
];

/** The folder that holds a zip-based document type's own parts: its marker part's folder. */
const mainRoot = (mediaType: MediaType) => {
  const marker = ZIP_DOCUMENTS.find((document) => document.mediaType === mediaType)?.marker;
  return marker?.slice(0, marker.indexOf("/") + 1);
};

/**
 * The names of a zip-based document's entries that lie outside its package folders: files a leaf
 * parser never reads (`payload.exe` beside `word/document.xml`), which go in the inventory unread
 * so a zip cannot hide them by passing for a document. Folders are left out; a name that cannot
 * be decoded comes back undefined and is recorded with its name withheld. Parts inside the
 * package folders, embedded objects included, are the leaf parser's to read.
 */
export function foreignParts(
  mediaType: MediaType,
  entries: readonly ZipEntry[],
): (string | undefined)[] {
  const main = mainRoot(mediaType);
  const roots = main === undefined ? SHARED_ROOTS : [...SHARED_ROOTS, main];
  const inPackage = (name: string) =>
    name === "[Content_Types].xml" ||
    roots.some((root) => name.startsWith(root)) ||
    SHARED_PARTS.some((part) => part.test(name));
  return entries
    .filter((entry) => !isDirectory(entry))
    .map(decodeEntryName)
    .filter((name) => name === undefined || !inPackage(name));
}
