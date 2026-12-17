import { aaError, type ChunkId, err, MAX_SEARCH_HITS, ok, type Result } from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore } from "@aa/store";
import type { KeywordHit, KeywordIndex, KeywordSearchOptions } from "#src/keyword-index.ts";
import type { KeywordQuery } from "#src/query.ts";
import { fuseRanks } from "#src/rrf.ts";
import { matchText } from "#src/spans.ts";
import type { ReadyVectorLeg } from "#src/vector-leg.ts";

const DEFAULT_LIMIT = 10;
const BAD_LIMIT = aaError(
  "USER_INVALID_ARGUMENT",
  `The number of hits must be 1 to ${MAX_SEARCH_HITS}`,
);

/**
 * Hybrid search (BUILD-SPEC search pipeline steps 2 to 4): the keyword leg's top 100 (by bm25,
 * `match` as given) and the vector leg's top 100 (prefilter and exact rescore), fused with
 * reciprocal rank fusion (k = 60), then the file filter, then the top `limit`. A hit's score is
 * its fused score; its spans are where the query's words are in its text, so a chunk the vector
 * leg alone found may have none.
 */
export async function hybridSearch(
  store: EngagementStore,
  keyword: KeywordIndex,
  vector: ReadyVectorLeg,
  query: KeywordQuery,
  options: KeywordSearchOptions = {},
): Promise<Result<KeywordHit[]>> {
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_HITS) return err(BAD_LIMIT);
  const keywordHits = await keyword.search(query, { ...options, limit: MAX_SEARCH_HITS });
  if (!keywordHits.ok) return keywordHits;
  const vectorHits = await vector.index.search(vector.embedding, { limit: MAX_SEARCH_HITS });
  if (!vectorHits.ok) return vectorHits;
  const known = new Map(keywordHits.value.map((hit) => [hit.chunk.id, hit]));
  const fused = fuseRanks([
    keywordHits.value.map((hit) => hit.chunk.id),
    vectorHits.value.map((hit) => hit.chunkId),
  ]);
  const files = options.fileIds === undefined ? null : new Set<string>(options.fileIds);
  const hits: KeywordHit[] = [];
  for (const { id: chunkId, score } of fused) {
    if (hits.length === limit) break;
    const hit = await materialise(store, known, chunkId, query);
    if (!hit.ok) return hit;
    if (hit.value === null || (files !== null && !files.has(hit.value.chunk.fileId))) continue;
    hits.push({ ...hit.value, score });
  }
  return ok(hits);
}

/** The chunk as the keyword leg found it, or decrypted now with the query's words marked. */
async function materialise(
  store: EngagementStore,
  known: ReadonlyMap<ChunkId, KeywordHit>,
  chunkId: ChunkId,
  query: KeywordQuery,
): Promise<Result<KeywordHit | null>> {
  const found = known.get(chunkId);
  if (found !== undefined) return ok(found);
  const chunk = await store.get(CHUNKS_TABLE, chunkId);
  if (!chunk.ok) return chunk;
  if (chunk.value === null) return ok(null);
  const { spans } = matchText(chunk.value.text, query, "any");
  return ok({ chunk: chunk.value, score: 0, spans });
}
