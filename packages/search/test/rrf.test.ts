import { describe, expect, test } from "bun:test";
import { ChunkId } from "@aa/core";
import fc from "fast-check";
import { fuseRanks, RRF_K } from "#src/rrf.ts";

const ids = Array.from({ length: 6 }, () => ChunkId.generate());
const [a, b, c, d] = ids as [ChunkId, ChunkId, ChunkId, ChunkId];

describe("reciprocal rank fusion", () => {
  test("sums 1 / (60 + rank) over the legs, so agreement between legs wins", () => {
    // b and d tie at 1 / 62: b was met first.
    const fused = fuseRanks([
      [a, b, c],
      [c, d],
    ]);
    expect(fused.map((hit) => hit.chunkId)).toEqual([c, a, b, d]);
    expect(fused[0]?.score).toBeCloseTo(1 / (RRF_K + 3) + 1 / (RRF_K + 1), 12);
    expect(fused[1]?.score).toBeCloseTo(1 / (RRF_K + 1), 12);
  });

  test("breaks ties by first appearance, leg by leg", () => {
    expect(fuseRanks([[a], [b]]).map((hit) => hit.chunkId)).toEqual([a, b]);
    expect(fuseRanks([[b], [a]]).map((hit) => hit.chunkId)).toEqual([b, a]);
  });

  test("keeps every chunk once, best first, for any legs", () => {
    const leg = fc.uniqueArray(fc.constantFrom(...ids), { maxLength: ids.length });
    fc.assert(
      fc.property(fc.array(leg, { maxLength: 3 }), (legs) => {
        const fused = fuseRanks(legs);
        expect(new Set(fused.map((hit) => hit.chunkId))).toEqual(new Set(legs.flat()));
        fused.slice(1).forEach((hit, i) => {
          expect(hit.score).toBeLessThanOrEqual(fused[i]?.score ?? 0);
        });
      }),
    );
  });
});
