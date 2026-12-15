/**
 * Minimal zip helpers for tests: a writer of stored (uncompressed) entries with a fixed
 * timestamp, so the same entries always give the same bytes, and a reader of stored or deflated
 * entries, to mutate what is inside a DOCX or XLSX. Test code only; no zip64, no encryption.
 */

const DOS_DATE_1980_01_01 = (0 << 9) | (1 << 5) | 1;
const VERSION = 20;
const STORED = 0;
const DEFLATED = 8;

interface Header {
  readonly name: Uint8Array;
  readonly crc: number;
  readonly size: number;
}

function localHeader({ name, crc, size }: Header): Uint8Array {
  const header = new Uint8Array(30 + name.byteLength);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(12, DOS_DATE_1980_01_01, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, size, true);
  view.setUint32(22, size, true);
  view.setUint16(26, name.byteLength, true);
  header.set(name, 30);
  return header;
}

function centralHeader({ name, crc, size }: Header, offset: number): Uint8Array {
  const header = new Uint8Array(46 + name.byteLength);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x02014b50, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, VERSION, true);
  view.setUint16(14, DOS_DATE_1980_01_01, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, size, true);
  view.setUint32(24, size, true);
  view.setUint16(28, name.byteLength, true);
  view.setUint32(42, offset, true);
  header.set(name, 46);
  return header;
}

function endOfCentralDirectory(count: number, size: number, offset: number): Uint8Array {
  const record = new Uint8Array(22);
  const view = new DataView(record.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return record;
}

/** A zip holding `entries` (path to text or bytes) in the given order, all stored. */
export function storedZip(entries: Readonly<Record<string, string | Uint8Array>>): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(entries)) {
    const data = typeof content === "string" ? encoder.encode(content) : content;
    const header = { name: encoder.encode(path), crc: Bun.hash.crc32(data), size: data.byteLength };
    central.push(centralHeader(header, offset));
    const local = localHeader(header);
    parts.push(local, data);
    offset += local.byteLength + data.byteLength;
  }
  const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0);
  return Buffer.concat([
    ...parts,
    ...central,
    endOfCentralDirectory(central.length, centralSize, offset),
  ]);
}

/** Every entry of a well-formed zip, by path, read through its central directory. */
export function zipEntries(zip: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.byteLength - 22;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = zip.subarray(dataAt, dataAt + compressed);
    if (method !== STORED && method !== DEFLATED) throw new Error(`zip method ${method}`);
    entries[name] = method === STORED ? data : Bun.inflateSync(data.slice());
    at += 46 + nameLength + extra;
  }
  return entries;
}
