import type { ChunkId } from "@aa/core";

/** The RRF constant (BUILD-SPEC search pipeline step 4). */
export const RRF_K = 60;

/** An item's fused score: the sum over the legs that ranked it of 1 / (k + rank). */
export interface Fused<Id extends string = ChunkId> {
  readonly id: Id;
  readonly score: number;
}

/**
 * Reciprocal rank fusion: each leg lists ids (of chunks, or of memory items) best first (rank 1
 * first); an id scores 1 / (k + rank) in every leg that has it. Best first; equal scores keep
 * the order in which the ids were first met, leg by leg, so the result is deterministic.
 */
export function fuseRanks<Id extends string>(
  legs: readonly (readonly Id[])[],
  k = RRF_K,
): Fused<Id>[] {
  const scores = new Map<Id, number>();
  for (const leg of legs) {
    leg.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  return [...scores]
    .map(([id, score], order) => ({ id, score, order }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ id, score }) => ({ id, score }));
}
