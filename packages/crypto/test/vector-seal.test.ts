import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { openSignCodes, openVectorShard, sealVectorShard } from "#src/vector-seal.ts";
import { signCodesOf, type VectorShard } from "#src/vector-shard.ts";
import { expectErr, flipBit, unwrap } from "./support/bytes.ts";
import { randomAeadKey } from "./support/keys.ts";
import { shards } from "./support/vectors.ts";

const key = await randomAeadKey();
const DECRYPT_FAILED = "SECURITY_DECRYPT_FAILED";
const shard: VectorShard = {
  dimensions: 16,
  count: 3,
  vectors: Int8Array.from({ length: 48 }, (_, i) => i - 24),
};

describe("sealed vector shards", () => {
  test("open the vectors and sign codes that were sealed", async () => {
    await fc.assert(
      fc.asyncProperty(shards, fc.nat({ max: 100_000 }), async (vectors, n) => {
        const sealed = unwrap(await sealVectorShard(key, n, vectors));
        expect(unwrap(await openVectorShard(key, n, sealed.vectors))).toEqual(vectors);
        expect(unwrap(await openSignCodes(key, n, sealed.signCodes))).toEqual(signCodesOf(vectors));
      }),
      { numRuns: 50 },
    );
  });

  test("any flipped bit of either part fails", async () => {
    const sealed = unwrap(await sealVectorShard(key, 7, shard));
    await fc.assert(
      fc.asyncProperty(fc.nat(), async (n) => {
        const v = flipBit(sealed.vectors, n % (sealed.vectors.byteLength * 8));
        const s = flipBit(sealed.signCodes, n % (sealed.signCodes.byteLength * 8));
        expectErr(await openVectorShard(key, 7, v), DECRYPT_FAILED);
        expectErr(await openSignCodes(key, 7, s), DECRYPT_FAILED);
      }),
      { numRuns: 300 },
    );
  });

  test("a part opens only as itself, for its own shard, under its own key", async () => {
    const sealed = unwrap(await sealVectorShard(key, 7, shard));
    expectErr(await openVectorShard(key, 8, sealed.vectors), DECRYPT_FAILED);
    expectErr(await openSignCodes(key, 8, sealed.signCodes), DECRYPT_FAILED);
    expectErr(await openVectorShard(key, 7, sealed.signCodes), DECRYPT_FAILED);
    expectErr(await openSignCodes(key, 7, sealed.vectors), DECRYPT_FAILED);
    expectErr(await openVectorShard(await randomAeadKey(), 7, sealed.vectors), DECRYPT_FAILED);
  });

  test("a shard number that is not a non-negative integer is a programmer error", async () => {
    for (const n of [-1, 1.5, Number.NaN]) {
      await expect(sealVectorShard(key, n, shard)).rejects.toThrow(TypeError);
      await expect(openVectorShard(key, n, new Uint8Array(64))).rejects.toThrow(TypeError);
    }
  });
});
