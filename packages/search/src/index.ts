/**
 * @aa/search: tokeniser, blinded FTS, hybrid search, RRF fusion.
 *
 * P3-T1 gives the keyword leg. `tokenise` is the one tokeniser for indexing and querying;
 * `parseQuery` turns what the assessor typed into terms and phrases; `openKeywordIndex` indexes an
 * engagement's chunks as HMAC-blinded tokens (through `@aa/store`'s FTS5 or postings index) and
 * searches them, returning each hit's chunk, bm25 score and matched spans; `matchText` finds a
 * query's spans in any text; `excerptOf` makes a terminal-safe one-line excerpt of a hit, and `searchHit` the hit as
 * `aa search` reports it.
 */
export { EXCERPT_CONTEXT, excerptOf } from "#src/excerpt.ts";
export {
  type KeywordHit,
  type KeywordIndex,
  type KeywordSearchOptions,
  openKeywordIndex,
  type SyncOptions,
} from "#src/keyword-index.ts";
export { type KeywordQuery, parseQuery, queryTokens } from "#src/query.ts";
export { searchHit } from "#src/report.ts";
export { matchText, type TextMatch } from "#src/spans.ts";
export { MAX_TOKEN_CHARS, type Token, tokenise } from "#src/tokenise.ts";
