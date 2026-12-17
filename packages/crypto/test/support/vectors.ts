import { VECTOR_SHARD_CAPACITY } from "@aa/core";
import fc from "fast-check";
import type { VectorShard } from "#src/vector-shard.ts";

/** Shards of 1 to 64 vectors of 8 to 128 dimensions (multiples of 8), or the full capacity. */
export const shards: fc.Arbitrary<VectorShard> = fc
  .tuple(
    fc.integer({ min: 1, max: 16 }),
    fc.oneof(fc.integer({ min: 1, max: 64 }), fc.constant(VECTOR_SHARD_CAPACITY)),
  )
  .chain(([eighths, count]) =>
    fc
      .int8Array({ minLength: eighths * 8 * count, maxLength: eighths * 8 * count })
      .map((values) => ({ dimensions: eighths * 8, count, vectors: new Int8Array(values) })),
  );
