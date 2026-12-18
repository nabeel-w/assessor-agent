import { aaError, type ChunkId, err, ok, type Result } from "@aa/core";
import { type AeadKey, openVectorShard, zeroise } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";
import { int8Similarity } from "#src/embed.ts";
import { shardCountOf } from "#src/sign-table.ts";

/** A candidate of the prefilter: its position, shard, slot and chunk. */
export interface Candidate {
  readonly position: number;
  readonly shard: number;
  readonly slot: number;
  readonly chunkId: ChunkId;
}

/** A rescored candidate: cosine similarity of the query with its int8 vector, -1 to 1. */
export interface Scored {
  readonly chunkId: ChunkId;
  readonly position: number;
  readonly score: number;
}

/** Shards decrypted at once: bounds the plaintext vectors in memory to this many shards. */
const PARALLEL_SHARDS = 4;

/** A shard the index's entries or counts name is not there, or not of the index's size. */
export const SHARD_MISSING = aaError(
  "SECURITY_TAMPER_DETECTED",
  "A vector shard of the index is missing or the wrong size",
);

/** Scores one shard's candidates; its plaintext vectors are zeroised before it returns. */
async function scoreShard(
  store: EngagementStore,
  key: AeadKey,
  unit: Float32Array,
  shard: number,
  expectedCount: number,
  candidates: readonly Candidate[],
): Promise<Result<Scored[]>> {
  const sealed = store.vectorIndex.vectors(shard);
  if (!sealed.ok) return sealed;
  if (sealed.value === null) return err(SHARD_MISSING);
  const opened = await openVectorShard(key, shard, sealed.value);
  if (!opened.ok) return opened;
  const { vectors, dimensions, count } = opened.value;
  const scored: Scored[] = [];
  for (const { position, slot, chunkId } of candidates) {
    if (count !== expectedCount || slot >= count || dimensions !== unit.length) {
      zeroise(new Uint8Array(vectors.buffer));
      return err(SHARD_MISSING);
    }
    scored.push({ chunkId, position, score: int8Similarity(unit, vectors, slot * dimensions) });
  }
  zeroise(new Uint8Array(vectors.buffer));
  return ok(scored);
}

/**
 * The exact int8 rescore (BUILD-SPEC search pipeline step 3): decrypts only the shards that hold
 * a candidate, a few at a time, and scores each candidate against the unit query vector. Best
 * first; equal scores in position order. `total` is the vectors the sign codes hold: a shard whose
 * vectors part holds another count (put back from an older state) is refused as tampered.
 */
export async function rescore(
  store: EngagementStore,
  key: AeadKey,
  unit: Float32Array,
  total: number,
  candidates: readonly Candidate[],
): Promise<Result<Scored[]>> {
  const byShard = Map.groupBy(candidates, (candidate) => candidate.shard);
  const shards = [...byShard.keys()].sort((a, b) => a - b);
  const scored: Scored[] = [];
  for (let at = 0; at < shards.length; at += PARALLEL_SHARDS) {
    const batch = shards.slice(at, at + PARALLEL_SHARDS);
    const results = await Promise.all(
      batch.map((shard) =>
        scoreShard(store, key, unit, shard, shardCountOf(total, shard), byShard.get(shard) ?? []),
      ),
    );
    for (const result of results) {
      if (!result.ok) return result;
      scored.push(...result.value);
    }
  }
  return ok(scored.sort((a, b) => b.score - a.score || a.position - b.position));
}
