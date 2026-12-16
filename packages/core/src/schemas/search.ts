import { z } from "zod";
import { ChunkId, EngagementId, EvidenceFileId } from "#src/ids.ts";
import { EntryPath, SegmentFields } from "#src/parse.ts";
import { Count } from "#src/schemas/records.ts";

/**
 * Search over an engagement's evidence (BUILD-SPEC, Local index, memory and embedding store;
 * P3-T1, FR-13, FR-26). The keyword index holds only HMAC-blinded tokens (`@aa/crypto`
 * `blindToken`), so these schemas describe what `aa search` reports to the assessor, never what
 * is stored.
 */

/**
 * Where the keyword index lives: an FTS5 table when SQLite has FTS5 (the default), else plain
 * postings tables with the same bm25 ranking. `@aa/store` picks one when it opens an engagement.
 */
export const SearchBackend = z.enum(["fts5", "postings"]);
export type SearchBackend = z.infer<typeof SearchBackend>;

/**
 * Which legs ran: `keyword` alone (P3-T1, or no embedding endpoint configured), or `hybrid`
 * keyword plus vector legs fused with RRF (P3-T2). Shown in the output, as the spec asks.
 */
export const SearchMode = z.enum(["keyword", "hybrid"]);
export type SearchMode = z.infer<typeof SearchMode>;

/**
 * How a query's terms combine: `all` (every term and phrase must be in the chunk; `aa search`'s
 * default) or `any` (at least one; ranked by bm25, for natural-language queries).
 */
export const SearchMatch = z.enum(["all", "any"]);
export type SearchMatch = z.infer<typeof SearchMatch>;

/** The most hits one search returns (the keyword leg's top 100, BUILD-SPEC search pipeline). */
export const MAX_SEARCH_HITS = 100;

/**
 * A span of a chunk's text, as offsets in UTF-16 code units (JavaScript string indices) into
 * `Chunk.text`: `text.slice(start, end)` is the matched text. End is exclusive.
 */
export const TextSpan = z
  .strictObject({ start: Count, end: Count })
  .refine((span) => span.end > span.start, "a span must not be empty");
export type TextSpan = z.infer<typeof TextSpan>;

/**
 * One hit of `aa search --json`: the chunk, where it came from (the evidence file's stored path,
 * the inner file of an archive or email, page, lines, cells), its score (higher is better; bm25
 * for the keyword leg), the matched spans in the chunk's text, and a short excerpt of that text
 * around the first span. Path and excerpt are client text: shown to the assessor, never logged.
 */
export const SearchHit = z.strictObject({
  chunkId: ChunkId,
  fileId: EvidenceFileId,
  path: z.string().min(1),
  entryPath: EntryPath.optional(),
  page: SegmentFields.page,
  lineStart: SegmentFields.lineStart,
  lineEnd: SegmentFields.lineEnd,
  cellRange: SegmentFields.cellRange,
  score: z.number(),
  spans: z.array(TextSpan),
  excerpt: z.string(),
});
export type SearchHit = z.infer<typeof SearchHit>;

/** `aa search --json` (BUILD-SPEC Appendix B: one schema per command in core). */
export const SearchReport = z.strictObject({
  engagementId: EngagementId,
  mode: SearchMode,
  backend: SearchBackend,
  match: SearchMatch,
  /** Chunks added to the keyword index before this search (ingested since the last search). */
  indexed: Count,
  hits: z.array(SearchHit).max(MAX_SEARCH_HITS),
});
export type SearchReport = z.infer<typeof SearchReport>;
