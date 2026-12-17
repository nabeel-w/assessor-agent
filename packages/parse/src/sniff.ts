import { type MediaType, PARSE_LIMITS } from "@aa/core";
import { MEDIA, ZIP_DOCUMENTS } from "#src/media-types.ts";
import { looksLikeEmail } from "#src/sniff-text.ts";
import { readCentralDirectory } from "#src/zip/central-directory.ts";

/** A file's type from its bytes, and the type it claimed, kept only when the two differ. */
export interface ResolvedType {
  readonly mediaType: MediaType;
  readonly declaredMediaType?: MediaType;
}

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** Signatures at offset 0, checked in order. */
const MAGIC: readonly (readonly [readonly number[], MediaType])[] = [
  [[0x89, ...ascii("PNG\r\n\x1a\n")], MEDIA.png],
  [[0xff, 0xd8, 0xff], MEDIA.jpeg],
  [ascii("GIF87a"), MEDIA.gif],
  [ascii("GIF89a"), MEDIA.gif],
  [ascii("II*\0"), MEDIA.tiff],
  [ascii("MM\0*"), MEDIA.tiff],
];
const ZIP_MAGIC = [ascii("PK\x03\x04"), ascii("PK\x05\x06")];
const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PDF_MAGIC = ascii("%PDF-");
/** PDF readers accept the header anywhere in the first 1024 bytes. */
const PDF_WINDOW = 1024;
/** Outlook message streams are named `__substg1.0_<tag>`; CFB stores names in UTF-16LE. */
const MSG_STREAM = new Uint8Array(Buffer.from("__substg1.0_", "utf16le"));
const UTF16_BOMS = [
  [0xff, 0xfe],
  [0xfe, 0xff],
];
/** Text is judged on its start; a parser still reads the whole file. */
const TEXT_WINDOW = 64 * 1024;

const startsWith = (bytes: Uint8Array, magic: readonly number[], at = 0) =>
  bytes.byteLength >= at + magic.length && magic.every((byte, i) => bytes[at + i] === byte);

function hasPdfHeader(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.byteLength, PDF_WINDOW) - PDF_MAGIC.length;
  for (let at = 0; at <= end; at++) if (startsWith(bytes, PDF_MAGIC, at)) return true;
  return false;
}

/** True if `bytes` start with a zip's local header or (for an empty zip) end record signature. */
export const hasZipMagic = (bytes: Uint8Array) =>
  ZIP_MAGIC.some((magic) => startsWith(bytes, magic));

/** DOCX, XLSX and PPTX are zips; the parts their central directory names tell them apart. */
function zipFlavour(bytes: Uint8Array): MediaType {
  const directory = readCentralDirectory(bytes, PARSE_LIMITS.maxEntries);
  if (!directory.ok) return MEDIA.zip;
  const decoder = new TextDecoder();
  const names = new Set(directory.value.entries.map((entry) => decoder.decode(entry.nameBytes)));
  if (!names.has("[Content_Types].xml")) return MEDIA.zip;
  return ZIP_DOCUMENTS.find((document) => names.has(document.marker))?.mediaType ?? MEDIA.zip;
}

function cfbFlavour(bytes: Uint8Array): MediaType {
  const haystack = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return haystack.indexOf(MSG_STREAM) >= 0 ? MEDIA.msg : MEDIA.cfb;
}

/** True for text with no control characters but tab, line feed, form feed and carriage return. */
const isPrintable = (text: string) =>
  ![...text].some((c) => {
    const code = c.charCodeAt(0);
    return (code < 0x20 && c !== "\t" && c !== "\n" && c !== "\f" && c !== "\r") || code === 0x7f;
  });

function textFlavour(bytes: Uint8Array): MediaType {
  if (UTF16_BOMS.some((bom) => startsWith(bytes, bom))) return MEDIA.text;
  let text: string;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    text = decoder.decode(bytes.subarray(0, TEXT_WINDOW), { stream: true });
  } catch {
    return MEDIA.unknown;
  }
  if (!isPrintable(text)) return MEDIA.unknown;
  return looksLikeEmail(text) ? MEDIA.eml : MEDIA.text;
}

/**
 * What a file is, from its bytes alone: magic numbers first, then structure (a zip's central
 * directory, a compound file's stream names, an RFC 5322 header block), then whether it is
 * text. A file's name or claimed type never enters into it.
 */
export function sniffMediaType(bytes: Uint8Array): MediaType {
  for (const [magic, mediaType] of MAGIC) if (startsWith(bytes, magic)) return mediaType;
  if (hasZipMagic(bytes)) return zipFlavour(bytes);
  if (startsWith(bytes, CFB_MAGIC)) return cfbFlavour(bytes);
  if (hasPdfHeader(bytes)) return MEDIA.pdf;
  return textFlavour(bytes);
}

/**
 * The type to parse a file as. The bytes decide; a claim is trusted only to narrow plain text
 * to a text subtype the parsers know (`text/csv`, `text/markdown`), which bytes cannot tell
 * apart. Any other claim that differs from the bytes is kept as `declaredMediaType`, so the
 * mismatch is recorded, and ignored.
 */
export function resolveMediaType(
  bytes: Uint8Array,
  declared: MediaType | undefined,
  canParse: (mediaType: MediaType) => boolean,
): ResolvedType {
  const mediaType = sniffMediaType(bytes);
  if (declared === undefined || declared === MEDIA.unknown || declared === mediaType) {
    return { mediaType };
  }
  if (mediaType === MEDIA.text && declared.startsWith("text/")) {
    return { mediaType: canParse(declared) ? declared : mediaType };
  }
  return { mediaType, declaredMediaType: declared };
}
