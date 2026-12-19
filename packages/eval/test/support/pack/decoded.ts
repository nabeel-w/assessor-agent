import { unzipEntries } from "@aa/parse/testing";
import type { PackFile } from "./formats.ts";

/**
 * What a pack file holds once unpacked (#125): each part of a DOCX, XLSX or zip (recursively),
 * and each base64 attachment of an email, as text. The synthetic-data checks read these as well
 * as the builder's text, so nothing hides in document properties, an inner file or an encoding.
 */
export interface DecodedPart {
  /** Where the part is, as `pack/path!inner/name`. */
  readonly where: string;
  readonly text: string;
  /** True for a file of its own (an archive's entry, an attachment), which carries the banner. */
  readonly standalone: boolean;
}

const CONTAINER = /\.(?:docx|xlsx|zip)$/;
const XML_PART = /\.(?:xml|rels)$/;
const decoder = new TextDecoder("utf-8", { fatal: true });

/** An XML part's character data: tags dropped, the five predefined entities read. */
const xmlText = (xml: string) =>
  xml
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

function unpack(where: string, bytes: Uint8Array, inArchive: boolean): DecodedPart[] {
  return unzipEntries(bytes).flatMap(({ name, data }) => {
    const inner = `${where}!${name}`;
    if (CONTAINER.test(name)) return unpack(inner, data, false);
    const text = decoder.decode(data);
    return [
      { where: inner, text: XML_PART.test(name) ? xmlText(text) : text, standalone: inArchive },
    ];
  });
}

/** The base64 bodies of a MIME message's parts, decoded. */
function attachments(where: string, message: string): DecodedPart[] {
  const parts: DecodedPart[] = [];
  for (const part of message.split(/\r\n--[^\r\n]+/)) {
    const [head = "", body = ""] = part.split("\r\n\r\n");
    if (!/^Content-Transfer-Encoding: base64$/im.test(head)) continue;
    const name = /filename="([^"]+)"/.exec(head)?.[1] ?? "attachment";
    const text = decoder.decode(Buffer.from(body.replace(/\s+/g, ""), "base64"));
    parts.push({ where: `${where}!${name}`, text, standalone: true });
  }
  return parts;
}

/** Every unpacked part of `file`; none for a file that is not a container or an email. */
export async function decodedParts(file: PackFile): Promise<DecodedPart[]> {
  const { path } = file.label;
  if (CONTAINER.test(path)) return unpack(path, await file.build(), path.endsWith(".zip"));
  if (path.endsWith(".eml")) return attachments(path, decoder.decode(await file.build()));
  return [];
}
