/**
 * The 1-bit prefilter (BUILD-SPEC, search pipeline step 3): each vector's sign codes (bit `d mod
 * 8` of byte `d div 8` set when dimension `d` is negative, as `@aa/crypto` stores them) scored by
 * Hamming distance to the query's, the nearest kept for the exact int8 rescore.
 */

const POPCOUNT = Uint8Array.from({ length: 256 }, (_, byte) => {
  let bits = 0;
  for (let rest = byte; rest > 0; rest >>= 1) bits += rest & 1;
  return bits;
});

/**
 * The positions of the `keep` vectors of `codes` (`count` vectors of `query.length` bytes each)
 * nearest to `query` by Hamming distance, in position order. Ties at the cut are kept in
 * position order. A counting selection: one pass for the distances, one for the cut, O(count).
 */
export function nearestBySignCodes(
  codes: Uint8Array,
  count: number,
  query: Uint8Array,
  keep: number,
): Uint32Array {
  const width = query.length;
  const distances = new Uint16Array(count);
  const histogram = new Uint32Array(width * 8 + 1);
  for (let vector = 0, offset = 0; vector < count; vector += 1) {
    let distance = 0;
    for (let byte = 0; byte < width; byte += 1, offset += 1) {
      distance += POPCOUNT[(codes[offset] ?? 0) ^ (query[byte] ?? 0)] ?? 0;
    }
    distances[vector] = distance;
    histogram[distance] = (histogram[distance] ?? 0) + 1;
  }
  const wanted = Math.min(keep, count);
  let cut = 0;
  let below = 0;
  while (cut < histogram.length && below + (histogram[cut] ?? 0) < wanted) {
    below += histogram[cut] ?? 0;
    cut += 1;
  }
  let atCut = wanted - below;
  const kept = new Uint32Array(wanted);
  let filled = 0;
  for (let vector = 0; vector < count && filled < wanted; vector += 1) {
    const distance = distances[vector] ?? 0;
    if (distance < cut || (distance === cut && atCut-- > 0)) kept[filled++] = vector;
  }
  return kept;
}
