import {
  type ChunkId,
  err,
  ok,
  type Result,
  VECTOR_SHARD_CAPACITY,
  type VectorIndexHeader,
} from "@aa/core";
import { type AeadKey, openVectorShard, sealVectorShard, signCodesOf, zeroise } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";
import { sealHeader } from "#src/header.ts";
import { SHARD_MISSING } from "#src/rescore.ts";
import type { SignTable } from "#src/sign-table.ts";

/** One embedded chunk, quantised. */
export interface NewVector {
  readonly chunkId: ChunkId;
  readonly vector: Int8Array<ArrayBuffer>;
}

/**
 * The shard being filled, in clear while a sync runs (at most one shard: 2 MiB at 512
 * dimensions), so each batch does not decrypt it again. Zeroised by `release`.
 */
export interface OpenShard {
  shard: number;
  count: number;
  vectors: Int8Array<ArrayBuffer>;
}

const bytesOf = (values: Int8Array<ArrayBuffer>) => new Uint8Array(values.buffer);

export const release = (open: OpenShard | null): void => {
  if (open !== null) zeroise(bytesOf(open.vectors));
};

/** The last shard if it has room, decrypted; a new empty shard after it otherwise. */
export async function shardToFill(
  store: EngagementStore,
  key: AeadKey,
  table: SignTable,
  dimensions: number,
): Promise<Result<OpenShard>> {
  const shard = Math.floor(table.count / VECTOR_SHARD_CAPACITY);
  const count = table.count % VECTOR_SHARD_CAPACITY;
  const vectors = new Int8Array(VECTOR_SHARD_CAPACITY * dimensions);
  if (count === 0) return ok({ shard, count, vectors });
  const sealed = store.vectorIndex.vectors(shard);
  if (!sealed.ok) return sealed;
  if (sealed.value === null) return err(SHARD_MISSING);
  const opened = await openVectorShard(key, shard, sealed.value);
  if (!opened.ok) return opened;
  if (opened.value.count !== count || opened.value.dimensions !== dimensions) {
    zeroise(bytesOf(opened.value.vectors));
    return err(SHARD_MISSING);
  }
  vectors.set(opened.value.vectors.subarray(0, count * dimensions));
  zeroise(bytesOf(opened.value.vectors));
  return ok({ shard, count, vectors });
}

/**
 * Appends `added` to `open` (all of them fit), seals the shard and writes it with the header,
 * then adds their sign codes to the table. On failure nothing is written and the table is as it
 * was.
 */
export async function appendToShard(
  store: EngagementStore,
  key: AeadKey,
  header: VectorIndexHeader,
  table: SignTable,
  open: OpenShard,
  added: readonly NewVector[],
): Promise<Result<void>> {
  const { dimensions } = header;
  const first = open.count;
  added.forEach(({ vector }, i) => {
    open.vectors.set(vector, (first + i) * dimensions);
  });
  const count = first + added.length;
  const shard = { dimensions, count, vectors: open.vectors.subarray(0, count * dimensions) };
  const [sealed, sealedHeader] = await Promise.all([
    sealVectorShard(key, open.shard, shard),
    sealHeader(key, header),
  ]);
  if (!sealed.ok) return sealed;
  if (!sealedHeader.ok) return sealedHeader;
  const written = store.vectorIndex.write(sealedHeader.value, {
    shard: open.shard,
    count,
    vectors: sealed.value.vectors,
    signCodes: sealed.value.signCodes,
    added: added.map(({ chunkId }, i) => ({ chunkId, slot: first + i })),
  });
  if (!written.ok) return written;
  const codes = signCodesOf({
    dimensions,
    count: added.length,
    vectors: open.vectors.subarray(first * dimensions, count * dimensions),
  });
  table.append(codes.codes, added.length);
  zeroise(codes.codes);
  open.count = count;
  return ok(undefined);
}
