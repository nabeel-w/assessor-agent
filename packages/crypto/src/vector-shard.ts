import { aaError, err, map, ok, type Result, VECTOR_SHARD_CAPACITY } from "@aa/core";

/**
 * The plaintext codec of a vector shard (BUILD-SPEC, Vector store): up to 4,096 int8 vectors,
 * and the 1-bit sign codes the prefilter scores. Both parts share one layout, little-endian:
 *
 *   version (1 byte) ‖ dimensions (u16) ‖ count (u16) ‖ body
 *
 * The vectors body is `count × dimensions` int8 values, vector after vector. The sign-codes body
 * is `count × dimensions / 8` bytes: bit `d mod 8` of byte `d div 8` of a vector's codes is 1 when
 * dimension `d` is negative (the int8's own sign bit). Each part is sealed on its own
 * (vector-seal.ts), so sign codes can be opened at unlock and vectors only when rescoring.
 */

export const VECTOR_SHARD_VERSION = 1;
const HEADER_BYTES = 5;
const BITS_PER_BYTE = 8;
/** Dimensions are a positive multiple of 8 (whole sign-code bytes) up to this bound. */
const MAX_DIMENSIONS = 4096;

export interface VectorShard {
  readonly dimensions: number;
  readonly count: number;
  /** `count × dimensions` values, vector after vector. */
  readonly vectors: Int8Array<ArrayBuffer>;
}

export interface SignCodes {
  readonly dimensions: number;
  readonly count: number;
  /** `count × dimensions / 8` bytes, vector after vector. */
  readonly codes: Uint8Array<ArrayBuffer>;
}

type Part = "vectors" | "signCodes";
interface Decoded {
  readonly dimensions: number;
  readonly count: number;
  readonly body: Uint8Array<ArrayBuffer>;
}

const MALFORMED = aaError("INTERNAL_PARSE_FAILED", "Vector shard is malformed");

const bytesPerVector = (part: Part, dimensions: number): number =>
  part === "vectors" ? dimensions : dimensions / BITS_PER_BYTE;

function validShape(part: Part, dimensions: number, count: number, bodyBytes: number): boolean {
  return (
    Number.isInteger(dimensions) &&
    dimensions > 0 &&
    dimensions <= MAX_DIMENSIONS &&
    dimensions % BITS_PER_BYTE === 0 &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= VECTOR_SHARD_CAPACITY &&
    bodyBytes === count * bytesPerVector(part, dimensions)
  );
}

/** Throws TypeError on a shape the spec does not allow: shards are built by our own code. */
function encode(part: Part, dimensions: number, count: number, body: Uint8Array) {
  if (!validShape(part, dimensions, count, body.byteLength)) {
    throw new TypeError("vector shard has an invalid shape");
  }
  const bytes = new Uint8Array(HEADER_BYTES + body.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VECTOR_SHARD_VERSION);
  view.setUint16(1, dimensions, true);
  view.setUint16(3, count, true);
  bytes.set(body, HEADER_BYTES);
  return bytes;
}

/** Never throws: anything but a well-formed part of the expected kind is INTERNAL_PARSE_FAILED. */
function decode(part: Part, bytes: Uint8Array<ArrayBuffer>): Result<Decoded> {
  if (bytes.byteLength < HEADER_BYTES) return err(MALFORMED);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dimensions = view.getUint16(1, true);
  const count = view.getUint16(3, true);
  const bodyBytes = bytes.byteLength - HEADER_BYTES;
  if (
    view.getUint8(0) !== VECTOR_SHARD_VERSION ||
    !validShape(part, dimensions, count, bodyBytes)
  ) {
    return err(MALFORMED);
  }
  return ok({ dimensions, count, body: bytes.subarray(HEADER_BYTES) });
}

const asBytes = (values: Int8Array<ArrayBuffer>) =>
  new Uint8Array(values.buffer, values.byteOffset, values.byteLength);

export function encodeVectorShard(shard: VectorShard): Uint8Array<ArrayBuffer> {
  return encode("vectors", shard.dimensions, shard.count, asBytes(shard.vectors));
}

/** The decoded vectors view the input buffer; they are not copied. */
export function decodeVectorShard(bytes: Uint8Array<ArrayBuffer>): Result<VectorShard> {
  return map(decode("vectors", bytes), ({ dimensions, count, body }) => ({
    dimensions,
    count,
    vectors: new Int8Array(body.buffer, body.byteOffset, body.byteLength),
  }));
}

export function encodeSignCodes(signs: SignCodes): Uint8Array<ArrayBuffer> {
  return encode("signCodes", signs.dimensions, signs.count, signs.codes);
}

/** The decoded codes view the input buffer; they are not copied. */
export function decodeSignCodes(bytes: Uint8Array<ArrayBuffer>): Result<SignCodes> {
  return map(decode("signCodes", bytes), ({ dimensions, count, body }) => ({
    dimensions,
    count,
    codes: body,
  }));
}

/** The sign codes of a shard: one bit per dimension, set when the value is negative. */
export function signCodesOf(shard: VectorShard): SignCodes {
  const codes = new Uint8Array(shard.vectors.length / BITS_PER_BYTE);
  shard.vectors.forEach((value, i) => {
    if (value < 0) codes[i >> 3] = (codes[i >> 3] ?? 0) | (1 << (i & 7));
  });
  return { dimensions: shard.dimensions, count: shard.count, codes };
}
