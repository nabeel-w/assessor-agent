import { ok, type Result, type SearchMatch, type SearchReport } from "@aa/core";
import {
  hybridSearch,
  type KeywordHit,
  type KeywordIndex,
  type KeywordQuery,
  openKeywordIndex,
  prepareVectorLeg,
  searchHit,
  type VectorLeg,
} from "@aa/search";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";

export interface SearchRequest {
  readonly query: KeywordQuery;
  /** What the assessor typed, embedded for the vector leg. */
  readonly text: string;
  readonly limit: number;
  readonly any: boolean;
  /** `--keyword-only`. */
  readonly keywordOnly: boolean;
}

/**
 * The vector leg, or why there is none: `--keyword-only`, no model configuration recorded (`aa
 * model set` was never run), or what `prepareVectorLeg` found (the model unavailable, the index
 * built with another model). The embeddings model is the one `aa model set --role embeddings`
 * configured.
 */
async function vectorLeg(
  opened: OpenEngagement,
  request: SearchRequest,
  deps: ModelClientDeps,
): Promise<Result<VectorLeg>> {
  if (request.keywordOnly) return ok({ ready: false, reason: "requested", embedded: 0 });
  if (opened.log.modelConfig === null) {
    return ok({ ready: false, reason: "not_configured", embedded: 0 });
  }
  const client = await modelClient(opened, "embeddings", deps);
  if (!client.ok) return client;
  const { port, endpoint } = client.value;
  return prepareVectorLeg(opened.store, opened.session, port, endpoint.model, request.text);
}

function hits(
  opened: OpenEngagement,
  keyword: KeywordIndex,
  leg: VectorLeg,
  request: SearchRequest,
  match: SearchMatch,
): Promise<Result<KeywordHit[]>> {
  const options = { limit: request.limit, match };
  return leg.ready
    ? hybridSearch(opened.store, keyword, leg, request.query, options)
    : keyword.search(request.query, options);
}

/**
 * Indexes what was ingested since the last search (blinded tokens, and vectors when the vector
 * leg runs), searches, and records `search.ran` (counts only). The file paths shown come from the
 * evidence file rows: only their paths are decrypted.
 */
export async function runSearch(
  opened: OpenEngagement,
  request: SearchRequest,
  deps: ModelClientDeps,
): Promise<Result<SearchReport>> {
  const { store, session, log } = opened;
  const keyword = await openKeywordIndex(store, session);
  if (!keyword.ok) return keyword;
  const indexed = await keyword.value.sync();
  if (!indexed.ok) return indexed;
  const leg = await vectorLeg(opened, request, deps);
  if (!leg.ok) return leg;
  const match = request.any ? "any" : "all";
  const found = await hits(opened, keyword.value, leg.value, request, match);
  if (!found.ok) return found;
  const files = await store.listFields(EVIDENCE_FILES_TABLE, ["id", "originalPath"]);
  if (!files.ok) return files;
  const paths = new Map(files.value.map((file) => [file.id, file.originalPath]));
  const report: SearchReport = {
    engagementId: store.engagementId,
    mode: leg.value.ready ? "hybrid" : "keyword",
    ...(!leg.value.ready && { keywordOnly: leg.value.reason }),
    backend: keyword.value.backend,
    match,
    indexed: indexed.value,
    embedded: leg.value.embedded,
    hits: found.value.map((hit) => searchHit(hit, paths.get(hit.chunk.fileId) ?? "?")),
  };
  const { engagementId: _id, hits: shown, ...counts } = report;
  const audited = await log.append("assessor", {
    action: "search.ran",
    payload: { ...counts, hits: shown.length },
  });
  return audited.ok ? ok(report) : audited;
}
