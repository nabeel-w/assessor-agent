import type { ChunkId } from "@aa/core";

/** The RRF constant (BUILD-SPEC search pipeline step 4). */
export const RRF_K = 60;

/** A chunk's fused score: the sum over the legs that ranked it of 1 / (k + rank). */
export interface Fused {
  readonly chunkId: ChunkId;
  readonly score: number;
}

/**
 * Reciprocal rank fusion: each leg lists chunk ids best first (rank 1 first); a chunk scores
 * 1 / (k + rank) in every leg that has it. Best first; equal scores keep the order in which the
 * chunks were first met, leg by leg, so the result is deterministic.
 */
export function fuseRanks(legs: readonly (readonly ChunkId[])[], k = RRF_K): Fused[] {
  const scores = new Map<ChunkId, number>();
  for (const leg of legs) {
    leg.forEach((chunkId, index) => {
      scores.set(chunkId, (scores.get(chunkId) ?? 0) + 1 / (k + index + 1));
    });
  }
  return [...scores]
    .map(([chunkId, score], order) => ({ chunkId, score, order }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ chunkId, score }) => ({ chunkId, score }));
}
