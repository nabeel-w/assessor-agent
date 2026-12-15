import { deflateSync } from "fflate";
import { concat, header } from "./zip-builder.ts";

/**
 * Zips laid out record by record, for the layouts in which a leaf's zip reader (JSZip under
 * mammoth, hucre) and the zip check would each read a different archive from the same bytes:
 * layouts A to D of the #89 security review, at a test's size. Synthetic data only.
 */

const encoder = new TextEncoder();

/** One entry: its name, its compressed bytes, the size and CRC-32 of what they inflate to. */
export interface Part {
  readonly name: string;
  readonly data: Uint8Array;
  readonly size: number;
  readonly crc: number;
}

/** The CRC and sizes a local header gives. */
interface LocalFields {
  readonly crc: number;
  readonly compressedSize: number;
  readonly size: number;
}

/** All 0, as a writer that streams (flag bit 3) leaves the local header. */
export const STREAMED: LocalFields = { crc: 0, compressedSize: 0, size: 0 };

/**
 * Header fields a layout sets; anything left out is what an honest writer writes. `local` applies
 * to the local header only; `method` (deflated unless set) to both records.
 */
interface Forged {
  readonly flags?: number;
  readonly method?: 0 | 8;
  readonly compressedSize?: number;
  readonly size?: number;
  readonly offset?: number;
  readonly extra?: Uint8Array;
  readonly local?: LocalFields;
  readonly localExtra?: Uint8Array;
  /** Unix mode bits for the central record, which is then made on Unix. */
  readonly unixMode?: number;
}

export const deflated = (parts: readonly (readonly [string, string])[]): Part[] =>
  parts.map(([name, text]) => {
    const raw = encoder.encode(text);
    return {
      name,
      data: deflateSync(raw, { level: 9 }),
      size: raw.byteLength,
      crc: Bun.hash.crc32(raw),
    };
  });

export function localRecord(part: Part, forged: Forged = {}): Uint8Array {
  const name = encoder.encode(part.name);
  const extra = forged.localExtra ?? new Uint8Array(0);
  const fixed = header(30, (v) => {
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, forged.flags ?? 0, true);
    v.setUint16(8, forged.method ?? 8, true);
    v.setUint32(14, forged.local?.crc ?? part.crc, true);
    v.setUint32(18, forged.local?.compressedSize ?? part.data.byteLength, true);
    v.setUint32(22, forged.local?.size ?? part.size, true);
    v.setUint16(26, name.byteLength, true);
    v.setUint16(28, extra.byteLength, true);
  });
  return concat([fixed, name, extra, part.data]);
}

export function centralRecord(part: Part, offset: number, forged: Forged = {}): Uint8Array {
  const name = encoder.encode(part.name);
  const extra = forged.extra ?? new Uint8Array(0);
  const fixed = header(46, (v) => {
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(4, forged.unixMode === undefined ? 20 : 0x0314, true);
    v.setUint16(6, 20, true);
    v.setUint16(8, forged.flags ?? 0, true);
    v.setUint16(10, forged.method ?? 8, true);
    v.setUint32(16, part.crc, true);
    v.setUint32(20, forged.compressedSize ?? part.data.byteLength, true);
    v.setUint32(24, forged.size ?? part.size, true);
    v.setUint16(28, name.byteLength, true);
    v.setUint16(30, extra.byteLength, true);
    v.setUint32(38, (forged.unixMode ?? 0) * 0x10000, true);
    v.setUint32(42, forged.offset ?? offset, true);
  });
  return concat([fixed, name, extra]);
}

export const endRecord = (count: number, size: number, offset: number, comment = 0) =>
  header(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, count, true);
    v.setUint16(10, count, true);
    v.setUint32(12, size, true);
    v.setUint32(16, offset, true);
    v.setUint16(20, comment, true);
  });

/** A Zip64 extra field holding `values`, each 64 bits. */
export const zip64Extra = (values: readonly number[]) =>
  header(4 + 8 * values.length, (v) => {
    v.setUint16(0, 1, true);
    v.setUint16(2, 8 * values.length, true);
    for (const [i, value] of values.entries()) v.setBigUint64(4 + 8 * i, BigInt(value), true);
  });

/** Local records end to end; each one's offset and where they end. */
function laidOut(records: readonly Uint8Array[]) {
  const offsets: number[] = [];
  let end = 0;
  for (const record of records) {
    offsets.push(end);
    end += record.byteLength;
  }
  return { bytes: concat(records), offsets, end };
}

const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const ML = "application/vnd.openxmlformats-officedocument";

const types = (overrides: readonly [string, string][]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="${ML}.${type}"/>`).join("")}</Types>`;
const rels = (links: readonly [string, string][]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL}">${links.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`).join("")}</Relationships>`;

const docxParts = (text: string): [string, string][] => [
  ["[Content_Types].xml", types([["/word/document.xml", "wordprocessingml.document.main+xml"]])],
  ["_rels/.rels", rels([["officeDocument", "word/document.xml"]])],
  [
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  ],
];
const xlsxParts = (text: string): [string, string][] => [
  [
    "[Content_Types].xml",
    types([
      ["/xl/workbook.xml", "spreadsheetml.sheet.main+xml"],
      ["/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet+xml"],
    ]),
  ],
  ["_rels/.rels", rels([["officeDocument", "xl/workbook.xml"]])],
  [
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${S}" xmlns:r="${OFFICE}"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  ],
  ["xl/_rels/workbook.xml.rels", rels([["worksheet", "worksheets/sheet1.xml"]])],
  [
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${S}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${text}</t></is></c></row></sheetData></worksheet>`,
  ],
];

/** What the hidden entries hold: about 1000:1 once deflated, the review's bombs at a test's size. */
const BOMB_TEXT = "a".repeat(1_000_000);
const HARMLESS = "harmless";

/** The data descriptor a streaming writer puts after an entry's data, with its signature. */
export const descriptor = (part: Part) =>
  header(16, (v) => {
    v.setUint32(0, 0x08074b50, true);
    v.setUint32(4, part.crc, true);
    v.setUint32(8, part.data.byteLength, true);
    v.setUint32(12, part.size, true);
  });

/**
 * An honest zip of `parts`, all deflated: a plain document to compare the layouts with. With
 * `streamed`, written the way JSZip's `streamFiles` and other streaming writers do: flag bit 3,
 * local sizes and CRC 0, a data descriptor after each entry's data, and a comment at the end.
 */
function honest(parts: readonly (readonly [string, string])[], streamed = false): Uint8Array {
  const items = deflated(parts);
  const flags = streamed ? 0x0808 : 0;
  const records = items.map((part) =>
    streamed
      ? concat([localRecord(part, { flags, local: STREAMED }), descriptor(part)])
      : localRecord(part),
  );
  const { bytes, offsets, end } = laidOut(records);
  const directory = concat(
    items.map((part, i) => centralRecord(part, offsets[i] as number, { flags })),
  );
  const comment = encoder.encode(streamed ? "synthetic comment" : "");
  const record = endRecord(items.length, directory.byteLength, end, comment.byteLength);
  return concat([bytes, directory, record, comment]);
}

/**
 * A: bytes between the central directory and the end record. The end record points at a
 * harmless directory; JSZip takes the gap for data put in front of the archive, shifts every
 * offset by its length and reads the second directory, in the gap, which points at the bomb.
 */
export function gapBeforeEndRecord(): Uint8Array {
  const benign = deflated(docxParts(HARMLESS));
  const bomb = deflated(docxParts(BOMB_TEXT));
  const locals = laidOut([...benign, ...bomb].map((part) => localRecord(part)));
  const first = concat(benign.map((part, i) => centralRecord(part, locals.offsets[i] as number)));
  const shift = first.byteLength;
  const second = concat(
    bomb.map((part, i) =>
      centralRecord(part, (locals.offsets[benign.length + i] as number) - shift),
    ),
  );
  return concat([locals.bytes, first, second, endRecord(benign.length, shift, locals.end)]);
}

/**
 * B: two Zip64 extra fields on `word/document.xml`'s central record, whose local header offset is
 * 0xFFFFFFFF. A reader that takes the first field finds a harmless entry; JSZip keeps the last,
 * the bomb.
 */
export function twoZip64Fields(): Uint8Array {
  const [types, rels, bomb] = deflated(docxParts(BOMB_TEXT)) as [Part, Part, Part];
  const harmless = deflated(docxParts(HARMLESS))[2] as Part;
  const padded = new Uint8Array(bomb.data.byteLength);
  padded.set(harmless.data); // zeros after the final block, so both have one compressed size
  const locals = laidOut(
    [types, rels, { ...harmless, data: padded }, bomb].map((p) => localRecord(p)),
  );
  const offsets = locals.offsets as [number, number, number, number];
  const directory = concat([
    centralRecord(types, offsets[0]),
    centralRecord(rels, offsets[1]),
    centralRecord(bomb, 0, {
      size: harmless.size,
      offset: 0xffffffff,
      extra: concat([zip64Extra([offsets[2]]), zip64Extra([offsets[3]])]),
    }),
  ]);
  return concat([locals.bytes, directory, endRecord(3, directory.byteLength, locals.end)]);
}

/**
 * C: a second end record after the real one, inside its comment, with a comment that runs past
 * the file. A reader that wants the comment to fit takes the first, which points at a harmless
 * directory; hucre takes the last signature, which points at the bomb's.
 */
export function secondEndRecord(): Uint8Array {
  const benign = deflated(xlsxParts(HARMLESS));
  const bomb = deflated(xlsxParts(BOMB_TEXT));
  const locals = laidOut([...benign, ...bomb].map((part) => localRecord(part)));
  const at = (i: number) => locals.offsets[i] as number;
  const first = concat(benign.map((part, i) => centralRecord(part, at(i))));
  const second = concat(bomb.map((part, i) => centralRecord(part, at(benign.length + i))));
  return concat([
    locals.bytes,
    first,
    second,
    endRecord(benign.length, first.byteLength, locals.end, 22),
    endRecord(bomb.length, second.byteLength, locals.end + first.byteLength, 0xffff),
  ]);
}

/**
 * D: the sheet's central record sets the data-descriptor flag (bit 3) with both sizes 0, so a
 * check that trusts it inflates nothing; hucre takes the sizes from the local header and
 * inflates the bomb behind it.
 */
export function emptyDescriptorEntry(): Uint8Array {
  const parts = deflated(xlsxParts(BOMB_TEXT));
  const sheet = parts.length - 1;
  const locals = laidOut(parts.map((part, i) => localRecord(part, { flags: i === sheet ? 8 : 0 })));
  const directory = concat(
    parts.map((part, i) =>
      i === sheet
        ? centralRecord(part, locals.offsets[i] as number, { flags: 8, compressedSize: 0, size: 0 })
        : centralRecord(part, locals.offsets[i] as number),
    ),
  );
  return concat([
    locals.bytes,
    directory,
    endRecord(parts.length, directory.byteLength, locals.end),
  ]);
}

/** Honest documents: a DOCX, and an XLSX whose entries set the data-descriptor flag. */
export const honestDocx = () => honest(docxParts("Synthetic policy text"));
export const honestStreamedXlsx = () => honest(xlsxParts("Synthetic cell"), true);

/**
 * A streamed zip with a local record its directory does not list right after the first entry's
 * data descriptor, where a streaming reader (Java's `ZipInputStream`) looks for the next entry.
 */
export function hiddenAfterDescriptor(): Uint8Array {
  const parts = deflated([
    ["a.txt", "a"],
    ["hidden.exe", "MZ"],
    ["b.txt", "b"],
  ]);
  const [first, hidden, last] = parts as [Part, Part, Part];
  const flags = 0x0808;
  const streamed = (part: Part) =>
    concat([localRecord(part, { flags, local: STREAMED }), descriptor(part)]);
  const { bytes, offsets, end } = laidOut([streamed(first), localRecord(hidden), streamed(last)]);
  const directory = concat([
    centralRecord(first, offsets[0] as number, { flags }),
    centralRecord(last, offsets[2] as number, { flags }),
  ]);
  return concat([bytes, directory, endRecord(2, directory.byteLength, end)]);
}
