import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { EngagementId, MemoryItemId } from "#src/ids.ts";
import { AssessmentOutcome, DecisionAction } from "#src/schemas/assessment.ts";
import { IsmId } from "#src/schemas/ism.ts";
import { Span } from "#src/schemas/proposal.ts";
import { Count, IsoInstant } from "#src/schemas/records.ts";
import {
  KeywordOnlyReason,
  MAX_SEARCH_HITS,
  SearchMatch,
  SearchMode,
  TextSpan,
} from "#src/schemas/search.ts";

/**
 * Engagement memory (BUILD-SPEC, Engagement memory; P3-T3, FR-30, FR-31): what the assessor has
 * told the engagement, kept so that a correction on one control shapes the proposals for later
 * ones. Every item is client text: the store encrypts every field but the id, and nothing of an
 * item is ever logged. Memory never leaves its engagement (SR-7).
 */

/** Where an item came from: a note, a decision's reason, a house-style rule or an RFI answer. */
export const MemoryKind = z.enum(["note", "decision", "style", "rfi"]);
export type MemoryKind = z.infer<typeof MemoryKind>;

/** The most items one engagement's memory holds: every search reads them all into memory. */
export const MAX_MEMORY_ITEMS = 10_000;
/** The longest text of one item. */
export const MAX_MEMORY_TEXT_CHARS = 8000;
/** The most controls, and evidence spans, one item links to. */
export const MAX_MEMORY_LINKS = 50;

export const MemoryText = z.string().trim().min(1).max(MAX_MEMORY_TEXT_CHARS);

const distinct = (ids: readonly string[]) => new Set(ids).size === ids.length;

/** The controls an item is about, each once. */
export const MemoryIsmIds = z
  .array(IsmId)
  .max(MAX_MEMORY_LINKS)
  .refine(distinct, "each control is linked once");

/** The decision a `decision` item records: the action and the outcome the assessor set. */
export const MemoryDecision = z.strictObject({
  action: DecisionAction,
  outcome: AssessmentOutcome,
});
export type MemoryDecision = z.infer<typeof MemoryDecision>;

/**
 * One memory item (BUILD-SPEC Appendix A `MemoryItem`): its text (the note, or the reason the
 * assessor typed with a decision), the controls and evidence spans it is linked to, and for a
 * decision what was decided. `revision` counts edits from 1, so a stored embedding of an older
 * text is known to be stale.
 */
export const MemoryItem = z
  .strictObject({
    id: plaintextAtRest(MemoryItemId),
    kind: MemoryKind,
    text: MemoryText,
    ismIds: MemoryIsmIds,
    spans: z.array(Span).max(MAX_MEMORY_LINKS),
    decision: MemoryDecision.optional(),
    createdAt: IsoInstant,
    updatedAt: IsoInstant,
    revision: Count.positive(),
  })
  .refine(
    (item) => (item.kind === "decision") === (item.decision !== undefined),
    "a decision item records its decision, and only a decision item does",
  );
export type MemoryItem = z.infer<typeof MemoryItem>;

/** `aa memory add|edit --json`: the item as stored. */
export const MemoryItemReport = z.strictObject({
  engagementId: EngagementId,
  item: MemoryItem,
});
export type MemoryItemReport = z.infer<typeof MemoryItemReport>;

/** `aa memory list --json`: the items, oldest first. */
export const MemoryListReport = z.strictObject({
  engagementId: EngagementId,
  items: z.array(MemoryItem).max(MAX_MEMORY_ITEMS),
});
export type MemoryListReport = z.infer<typeof MemoryListReport>;

/** `aa memory delete --json`. */
export const MemoryDeleteReport = z.strictObject({
  engagementId: EngagementId,
  id: MemoryItemId,
  kind: MemoryKind,
});
export type MemoryDeleteReport = z.infer<typeof MemoryDeleteReport>;

/** One item a memory search found: its fused (or bm25) score and the query's spans in its text. */
export const MemoryHit = z.strictObject({
  item: MemoryItem,
  score: z.number(),
  spans: z.array(TextSpan),
});
export type MemoryHit = z.infer<typeof MemoryHit>;

/** `aa memory search --json`: as `aa search` reports, for memory items. */
export const MemorySearchReport = z
  .strictObject({
    engagementId: EngagementId,
    mode: SearchMode,
    keywordOnly: KeywordOnlyReason.optional(),
    match: SearchMatch,
    /** Items embedded before this search (new or edited since the last). */
    embedded: Count,
    hits: z.array(MemoryHit).max(MAX_SEARCH_HITS),
  })
  .refine(
    (report) => (report.mode === "keyword") === (report.keywordOnly !== undefined),
    "a keyword-only search says why, and only a keyword-only search does",
  );
export type MemorySearchReport = z.infer<typeof MemorySearchReport>;
