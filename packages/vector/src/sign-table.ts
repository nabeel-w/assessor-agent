import { VECTOR_SHARD_CAPACITY } from "@aa/core";
import { zeroise } from "@aa/crypto";

/**
 * The decrypted sign codes of every vector, in memory after unlock (BUILD-SPEC: about 13 MB for
 * 200,000 vectors), one after another in position order. Shards are filled in order, so the
 * vector at position `p` is slot `p mod 4096` of shard `p div 4096`.
 */
export interface SignTable {
  /** Bytes of sign codes per vector (dimensions / 8). */
  readonly width: number;
  readonly count: number;
  /** The codes of all `count` vectors (a view; valid until the next append). */
  readonly codes: Uint8Array;
  append(codes: Uint8Array, vectors: number): void;
  /** Overwrites the codes with zeros and empties the table. */
  clear(): void;
}

export const locationOf = (position: number) => ({
  shard: Math.floor(position / VECTOR_SHARD_CAPACITY),
  slot: position % VECTOR_SHARD_CAPACITY,
});

/**
 * Vectors in shard `shard` of an index holding `total`: every shard is full but the last. Both
 * sealed parts of a shard must hold exactly this many, so a part put back from an older state of
 * the index (fewer vectors, same shard number) is refused.
 */
export const shardCountOf = (total: number, shard: number): number =>
  Math.min(VECTOR_SHARD_CAPACITY, Math.max(0, total - shard * VECTOR_SHARD_CAPACITY));

export function signTable(width: number): SignTable {
  let buffer = new Uint8Array(0);
  let count = 0;
  return {
    width,
    get count() {
      return count;
    },
    get codes() {
      return buffer.subarray(0, count * width);
    },
    append(codes, vectors) {
      const needed = (count + vectors) * width;
      if (needed > buffer.length) {
        const grown = new Uint8Array(Math.max(needed, buffer.length * 2));
        grown.set(buffer.subarray(0, count * width));
        zeroise(buffer);
        buffer = grown;
      }
      buffer.set(codes.subarray(0, vectors * width), count * width);
      count += vectors;
    },
    clear() {
      zeroise(buffer);
      buffer = new Uint8Array(0);
      count = 0;
    },
  };
}
