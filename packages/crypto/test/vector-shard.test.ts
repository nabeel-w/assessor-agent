import { describe, expect, test } from "bun:test";
import { VECTOR_SHARD_CAPACITY } from "@aa/core";
import fc from "fast-check";
import {
  decodeSignCodes,
  decodeVectorShard,
  encodeSignCodes,
  encodeVectorShard,
  signCodesOf,
  type VectorShard,
} from "#src/vector-shard.ts";
import { expectErr, toHex, unwrap } from "./support/bytes.ts";
import { shards } from "./support/vectors.ts";

const MALFORMED = "INTERNAL_PARSE_FAILED";
const twoVectors: VectorShard = {
  dimensions: 8,
  count: 2,
  vectors: Int8Array.from([1, -1, 0, -128, 127, 5, -5, 0, -1, -1, -1, -1, -1, -1, -1, -1]),
};

describe("vector shard layout", () => {
  test("is version, u16 dimensions, u16 count (little-endian), then the int8 values", () => {
    expect(toHex(encodeVectorShard(twoVectors))).toBe(
      ["01", "0800", "0200", "01ff00807f05fb00", "ffffffffffffffff"].join(""),
    );
  });

  test("sign codes set bit d of a vector's codes when dimension d is negative", () => {
    const signs = signCodesOf(twoVectors);
    // Vector 0 is negative at dimensions 1, 3 and 6: 0b0100_1010. Vector 1 is all negative.
    expect(toHex(signs.codes)).toBe("4aff");
    expect(toHex(encodeSignCodes(signs))).toBe("01080002004aff");
  });

  test("round-trips any valid shard and its sign codes", () => {
    fc.assert(
      fc.property(shards, (shard) => {
        expect(unwrap(decodeVectorShard(encodeVectorShard(shard)))).toEqual(shard);
        const signs = signCodesOf(shard);
        expect(unwrap(decodeSignCodes(encodeSignCodes(signs)))).toEqual(signs);
      }),
      { numRuns: 100 },
    );
  });

  test("encoding a shape the spec does not allow is a programmer error", () => {
    const bad: VectorShard[] = [
      { dimensions: 12, count: 1, vectors: new Int8Array(12) },
      { dimensions: 0, count: 1, vectors: new Int8Array(0) },
      { dimensions: 8, count: 0, vectors: new Int8Array(0) },
      { dimensions: 8, count: 2, vectors: new Int8Array(8) },
      { dimensions: 8, count: VECTOR_SHARD_CAPACITY + 1, vectors: new Int8Array(8 * 4097) },
      { dimensions: 4104, count: 1, vectors: new Int8Array(4104) },
    ];
    for (const shard of bad) expect(() => encodeVectorShard(shard)).toThrow(TypeError);
  });
});

describe("decoders never throw", () => {
  const decoders = [decodeVectorShard, decodeSignCodes] as const;

  test("on any bytes, they return a shard or INTERNAL_PARSE_FAILED", () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 600 }),
        fc.constantFrom(...decoders),
        (raw, decode) => {
          const bytes = new Uint8Array(raw);
          const result = decode(bytes);
          if (!result.ok) expect(result.error.code).toBe(MALFORMED);
        },
      ),
      { numRuns: 5000 },
    );
  });

  test("on a valid header with any body, or a valid encoding with any change of shape", () => {
    const headers = fc
      .tuple(
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 0xffff }),
        fc.integer({ min: 0, max: 0xffff }),
      )
      .map(([version, dimensions, count]) => {
        const header = new Uint8Array(5);
        const view = new DataView(header.buffer);
        view.setUint8(0, version);
        view.setUint16(1, dimensions, true);
        view.setUint16(3, count, true);
        return header;
      });
    fc.assert(
      fc.property(
        headers,
        fc.uint8Array({ maxLength: 300 }),
        fc.constantFrom(...decoders),
        (header, body, decode) => {
          const bytes = new Uint8Array(header.byteLength + body.byteLength);
          bytes.set(header);
          bytes.set(body, header.byteLength);
          const result = decode(bytes);
          if (!result.ok) expect(result.error.code).toBe(MALFORMED);
        },
      ),
      { numRuns: 5000 },
    );
  });

  test("a truncated, extended or re-versioned encoding is refused", () => {
    fc.assert(
      fc.property(shards, fc.nat(), (shard, n) => {
        const bytes = encodeVectorShard(shard);
        expectErr(decodeVectorShard(bytes.slice(0, n % bytes.byteLength)), MALFORMED);
        const longer = new Uint8Array(bytes.byteLength + 1);
        longer.set(bytes);
        expectErr(decodeVectorShard(longer), MALFORMED);
        const reversioned = bytes.slice();
        reversioned[0] = 2;
        expectErr(decodeVectorShard(reversioned), MALFORMED);
        expectErr(decodeSignCodes(bytes), MALFORMED);
      }),
      { numRuns: 100 },
    );
  });
});
