import type { SearchHit } from "@aa/core";
import { excerptOf } from "#src/excerpt.ts";
import type { KeywordHit } from "#src/keyword-index.ts";

/**
 * A hit as `aa search` reports it (`SearchHit` in core): where the chunk came from, given the
 * stored path of its evidence file, its score and spans, and an excerpt around the first span.
 */
export function searchHit(hit: KeywordHit, path: string): SearchHit {
  const { chunk, score, spans } = hit;
  return {
    chunkId: chunk.id,
    fileId: chunk.fileId,
    path,
    ...(chunk.entryPath === undefined ? {} : { entryPath: chunk.entryPath }),
    ...(chunk.page === undefined ? {} : { page: chunk.page }),
    ...(chunk.lineStart === undefined ? {} : { lineStart: chunk.lineStart }),
    ...(chunk.lineEnd === undefined ? {} : { lineEnd: chunk.lineEnd }),
    ...(chunk.cellRange === undefined ? {} : { cellRange: chunk.cellRange }),
    score,
    spans: [...spans],
    excerpt: excerptOf(chunk.text, spans[0]),
  };
}
