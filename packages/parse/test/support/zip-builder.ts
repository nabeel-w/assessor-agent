import { deflateSync } from "fflate";

/** One entry of a synthetic zip; the overrides forge headers the way hostile archives do. */
export interface ZipSpec {
  readonly name: string | Uint8Array;
  readonly data?: Uint8Array | string;
  readonly method?: 0 | 8 | 99;
  /** Declared uncompressed size, when it should lie. */
  readonly declaredSize?: number;
  readonly flags?: number;
  /** Unix mode bits, such as 0o120777 for a symbolic link. */
  readonly unixMode?: number;
}

const encoder = new TextEncoder();
const bytesOf = (value: Uint8Array | string) =>
  typeof value === "string" ? encoder.encode(value) : value;

export function header(size: number, fill: (view: DataView) => void): Uint8Array {
  const out = new Uint8Array(size);
  fill(new DataView(out.buffer));
  return out;
}

export const concat = (parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
};

/**
 * Writes a zip by hand (stored or deflated entries, each with its CRC-32, no data descriptors, a
 * zero timestamp), so the same entries always give the same bytes and tests can forge what real
 * tools never write: lying sizes, unsafe names, links, encrypted flags, bombs. The one test zip
 * writer; hostile-zip.ts lays out records itself only for the layouts this one cannot express.
 */
export function buildZip(specs: readonly ZipSpec[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const spec of specs) {
    const name = bytesOf(spec.name);
    const raw = bytesOf(spec.data ?? "");
    const method = spec.method ?? 8;
    const data = method === 8 ? deflateSync(raw) : raw;
    const size = spec.declaredSize ?? raw.byteLength;
    const flags = spec.flags ?? 0x0800;
    const crc = Bun.hash.crc32(raw);
    const local = header(30, (v) => {
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, flags, true);
      v.setUint16(8, method, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, data.byteLength, true);
      v.setUint32(22, size, true);
      v.setUint16(26, name.byteLength, true);
    });
    const central = header(46, (v) => {
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, spec.unixMode === undefined ? 20 : 0x0314, true);
      v.setUint16(6, 20, true);
      v.setUint16(8, flags, true);
      v.setUint16(10, method, true);
      v.setUint32(16, crc, true);
      v.setUint32(20, data.byteLength, true);
      v.setUint32(24, size, true);
      v.setUint16(28, name.byteLength, true);
      v.setUint32(38, ((spec.unixMode ?? 0) << 16) >>> 0, true);
      v.setUint32(42, offset, true);
    });
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.byteLength + name.byteLength + data.byteLength;
  }
  const directory = concat(centrals);
  const end = header(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, specs.length, true);
    v.setUint16(10, specs.length, true);
    v.setUint32(12, directory.byteLength, true);
    v.setUint32(16, offset, true);
  });
  return concat([...locals, directory, end]);
}

/** A zip of `entries` (path to text or bytes) in the given order, all stored. */
export const storedZip = (entries: Readonly<Record<string, string | Uint8Array>>): Uint8Array =>
  buildZip(Object.entries(entries).map(([name, data]) => ({ name, data, method: 0 })));

/** A zip holding `inner` as `name`, `levels` times over: the shape of a recursive bomb. */
export function nestZip(inner: Uint8Array, name: string, levels: number): Uint8Array {
  let bytes = inner;
  for (let i = 0; i < levels; i++) bytes = buildZip([{ name, data: bytes }]);
  return bytes;
}

/**
 * `zip` (as `buildZip` writes it) with its last central record repeated until there are `copies`
 * of it, all pointing at one entry's data: the overlapping-entry bomb, where each record looks
 * harmless and together they inflate the same bytes again and again.
 */
export function repeatLastRecord(zip: Uint8Array, copies: number): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const endAt = zip.byteLength - 22;
  const count = view.getUint16(endAt + 10, true);
  let lastAt = view.getUint32(endAt + 16, true);
  for (let i = 1; i < count; i++) {
    lastAt += 46 + view.getUint16(lastAt + 28, true) + view.getUint16(lastAt + 30, true);
  }
  const record = zip.subarray(lastAt, endAt);
  const records = concat([
    zip.subarray(view.getUint32(endAt + 16, true), endAt),
    ...Array.from({ length: copies - 1 }, () => record),
  ]);
  const end = zip.slice(endAt);
  const endView = new DataView(end.buffer);
  endView.setUint16(8, count + copies - 1, true);
  endView.setUint16(10, count + copies - 1, true);
  endView.setUint32(12, records.byteLength, true);
  return concat([zip.subarray(0, view.getUint32(endAt + 16, true)), records, end]);
}

/** A zip of one entry whose central record is there `copies` times: see `repeatLastRecord`. */
export const overlappingZip = (data: Uint8Array, copies: number): Uint8Array =>
  repeatLastRecord(buildZip([{ name: "a.txt", data }]), copies);

/**
 * `zip` (as `buildZip` writes it) with its first central record taken out: the first entry's local
 * record and data stay where they were, so a streaming reader still finds it, but the directory
 * no longer lists it.
 */
export function dropFirstRecord(zip: Uint8Array): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const endAt = zip.byteLength - 22;
  const directoryAt = view.getUint32(endAt + 16, true);
  const recordEnd = directoryAt + 46 + view.getUint16(directoryAt + 28, true);
  const end = zip.slice(endAt);
  const endView = new DataView(end.buffer);
  endView.setUint16(8, view.getUint16(endAt + 8, true) - 1, true);
  endView.setUint16(10, view.getUint16(endAt + 10, true) - 1, true);
  endView.setUint32(12, endAt - recordEnd, true);
  return concat([zip.subarray(0, directoryAt), zip.subarray(recordEnd, endAt), end]);
}
