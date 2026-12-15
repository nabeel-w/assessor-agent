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

function header(size: number, fill: (view: DataView) => void): Uint8Array {
  const out = new Uint8Array(size);
  fill(new DataView(out.buffer));
  return out;
}

const concat = (parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
};

/**
 * Writes a zip by hand (stored or deflated entries, no data descriptors), so tests can forge
 * what real tools never write: lying sizes, unsafe names, links, encrypted flags, bombs.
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
    const local = header(30, (v) => {
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, flags, true);
      v.setUint16(8, method, true);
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

/** A zip holding `inner` as `name`, `levels` times over: the shape of a recursive bomb. */
export function nestZip(inner: Uint8Array, name: string, levels: number): Uint8Array {
  let bytes = inner;
  for (let i = 0; i < levels; i++) bytes = buildZip([{ name, data: bytes }]);
  return bytes;
}

/**
 * A zip whose `copies` central records all point at one entry's data, the overlapping-entry
 * bomb: each record looks harmless, together they inflate the same bytes again and again.
 */
export function overlappingZip(data: Uint8Array, copies: number): Uint8Array {
  const single = buildZip([{ name: "a.txt", data }]);
  const view = new DataView(single.buffer);
  const endAt = single.byteLength - 22;
  const directoryAt = view.getUint32(endAt + 16, true);
  const record = single.subarray(directoryAt, endAt);
  const records = concat(Array.from({ length: copies }, () => record));
  const end = single.slice(endAt);
  const endView = new DataView(end.buffer);
  endView.setUint16(8, copies, true);
  endView.setUint16(10, copies, true);
  endView.setUint32(12, records.byteLength, true);
  return concat([single.subarray(0, directoryAt), records, end]);
}
