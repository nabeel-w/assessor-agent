import { type Embedder, type ModelName, ok, type Result } from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import type { EngagementStore } from "@aa/store";
import { hybridSearch } from "#src/hybrid.ts";
import type { KeywordHit, KeywordIndex } from "#src/keyword-index.ts";
import { anyWordQuery } from "#src/query.ts";
import { prepareVectorLeg } from "#src/vector-leg.ts";

/** The embedding model for the vector leg and its configured name. */
export interface EvidenceEmbedding {
  readonly embedder: Embedder;
  readonly model: ModelName;
}

/** The best `limit` evidence chunks for `text`, any of its words. */
export type SearchEvidence = (text: string, limit: number) => Promise<Result<KeywordHit[]>>;

/**
 * Evidence search for text that is not a typed query (a control's statement, the agent's own
 * search, an evaluation topic): any of the text's words, hybrid when `embedding` is given and
 * the vector leg is ready, otherwise the keyword leg alone. Text with no words finds nothing.
 * The caller syncs the keyword index first; the vector leg syncs itself.
 */
export const evidenceSearch =
  (
    store: EngagementStore,
    session: EngagementSession,
    keyword: KeywordIndex,
    embedding: EvidenceEmbedding | null,
  ): SearchEvidence =>
  async (text, limit) => {
    const query = anyWordQuery(text);
    if (query.terms.length === 0) return ok([]);
    const options = { limit, match: "any" } as const;
    if (embedding === null) return keyword.search(query, options);
    const leg = await prepareVectorLeg(store, session, embedding.embedder, embedding.model, text);
    if (!leg.ok) return leg;
    return leg.value.ready
      ? hybridSearch(store, keyword, leg.value, query, options)
      : keyword.search(query, options);
  };
