import { andThen, map, type Result } from "@aa/core";
import { type AssociatedData, columnAssociatedData } from "#src/ad.ts";
import { type AeadKey, open, seal } from "#src/aead.ts";
import {
  decodeSignCodes,
  decodeVectorShard,
  encodeSignCodes,
  encodeVectorShard,
  type SignCodes,
  signCodesOf,
  VECTOR_SHARD_VERSION,
  type VectorShard,
} from "#src/vector-shard.ts";
import { zeroise } from "#src/zeroise.ts";

/** The two sealed parts of a shard, stored as blobs in the `vector_shards` table. */
export interface SealedVectorShard {
  readonly vectors: Uint8Array<ArrayBuffer>;
  readonly signCodes: Uint8Array<ArrayBuffer>;
}

/**
 * `aa1|vector_shards|<part>|<shard>|<version>`: a sealed part opens only as the same part of the
 * same shard, so parts cannot be swapped between shards or with each other.
 */
function shardAd(shard: number, part: "vectors" | "sign_codes"): AssociatedData {
  if (!Number.isSafeInteger(shard) || shard < 0) {
    throw new TypeError("shard must be a non-negative integer");
  }
  const context = { table: "vector_shards", column: part, rowId: String(shard) };
  return columnAssociatedData({ ...context, schemaVersion: VECTOR_SHARD_VERSION });
}

/**
 * Seals shard number `shard` under the vector key (HKDF(DK, `index/vectors`)) as two blobs: the
 * int8 vectors and their sign codes. The sign codes and the encoded plaintext copies are
 * zeroised.
 */
export async function sealVectorShard(
  key: AeadKey,
  shard: number,
  vectors: VectorShard,
): Promise<Result<SealedVectorShard>> {
  const plainVectors = encodeVectorShard(vectors);
  const signs = signCodesOf(vectors);
  const plainSigns = encodeSignCodes(signs);
  zeroise(signs.codes);
  const [sealedVectors, sealedSigns] = await Promise.all([
    seal(key, plainVectors, shardAd(shard, "vectors")),
    seal(key, plainSigns, shardAd(shard, "sign_codes")),
  ]);
  zeroise(plainVectors, plainSigns);
  return andThen(sealedVectors, (v) => map(sealedSigns, (s) => ({ vectors: v, signCodes: s })));
}

/** Opens the int8 vectors of shard number `shard`; any change fails SECURITY_DECRYPT_FAILED. */
export async function openVectorShard(
  key: AeadKey,
  shard: number,
  sealed: Uint8Array<ArrayBuffer>,
): Promise<Result<VectorShard>> {
  return andThen(await open(key, sealed, shardAd(shard, "vectors")), decodeVectorShard);
}

/** Opens the sign codes of shard number `shard`; any change fails SECURITY_DECRYPT_FAILED. */
export async function openSignCodes(
  key: AeadKey,
  shard: number,
  sealed: Uint8Array<ArrayBuffer>,
): Promise<Result<SignCodes>> {
  return andThen(await open(key, sealed, shardAd(shard, "sign_codes")), decodeSignCodes);
}
