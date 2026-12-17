import {
  type ClockPort,
  type IsmId,
  type MemoryDeleteReport,
  type MemoryItemId,
  type MemoryItemReport,
  type MemoryKind,
  type MemoryListReport,
  type MemorySearchReport,
  ok,
  type Result,
  type SearchMatch,
} from "@aa/core";
import {
  addMemoryItem,
  deleteMemoryItem,
  editMemoryItem,
  listMemory,
  type MemoryContext,
  type MemoryFilter,
  searchMemory,
} from "@aa/memory";
import type { KeywordQuery } from "@aa/search";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClientDeps } from "#src/model/client.ts";
import { searchEmbedding } from "#src/model/embeddings.ts";

/**
 * Memory changes made at the command line, and decisions made on the review screen, are the
 * assessor's, in the engagement's log.
 */
export const contextOf = (opened: OpenEngagement, clock: ClockPort): MemoryContext => ({
  store: opened.store,
  clock,
  audit: (event) => opened.log.append("assessor", event),
});

const itemReport = (opened: OpenEngagement) => (item: MemoryItemReport["item"]) =>
  ({ engagementId: opened.store.engagementId, item }) satisfies MemoryItemReport;

export interface AddRequest {
  readonly kind: MemoryKind;
  readonly text: string;
  readonly ismIds: readonly IsmId[];
}

/** `aa memory add`: a note, house-style rule or RFI answer, linked to the controls given. */
export async function runAdd(
  opened: OpenEngagement,
  request: AddRequest,
  clock: ClockPort,
): Promise<Result<MemoryItemReport>> {
  const added = await addMemoryItem(contextOf(opened, clock), request);
  return added.ok ? ok(itemReport(opened)(added.value)) : added;
}

export interface EditRequest {
  readonly id: MemoryItemId;
  readonly text?: string | undefined;
  readonly ismIds?: readonly IsmId[] | undefined;
}

/** `aa memory edit`: a new text or new controls for one item. */
export async function runEdit(
  opened: OpenEngagement,
  { id, ...change }: EditRequest,
  clock: ClockPort,
): Promise<Result<MemoryItemReport>> {
  const edited = await editMemoryItem(contextOf(opened, clock), id, change);
  return edited.ok ? ok(itemReport(opened)(edited.value)) : edited;
}

/** `aa memory delete`: removes one item and its embedding, the delete audited first. */
export async function runDelete(
  opened: OpenEngagement,
  id: MemoryItemId,
  clock: ClockPort,
): Promise<Result<MemoryDeleteReport>> {
  const deleted = await deleteMemoryItem(contextOf(opened, clock), id);
  if (!deleted.ok) return deleted;
  return ok({ engagementId: opened.store.engagementId, id, kind: deleted.value.kind });
}

/** `aa memory list`: every item that passes the filter, oldest first. */
export async function runList(
  opened: OpenEngagement,
  filter: MemoryFilter,
): Promise<Result<MemoryListReport>> {
  const items = await listMemory(opened.store, filter);
  return items.ok ? ok({ engagementId: opened.store.engagementId, items: items.value }) : items;
}

export interface MemorySearchCommand {
  readonly query: KeywordQuery;
  readonly text: string;
  readonly limit: number;
  readonly any: boolean;
  readonly keywordOnly: boolean;
  readonly filter: MemoryFilter;
}

/**
 * `aa memory search`: hybrid search over memory with the configured embeddings model (keyword
 * alone when asked, or with no model, and the report says why), then `memory.searched` (counts
 * only, never the query).
 */
export async function runMemorySearch(
  opened: OpenEngagement,
  request: MemorySearchCommand,
  deps: ModelClientDeps,
): Promise<Result<MemorySearchReport>> {
  const embedding = await searchEmbedding(opened, request.keywordOnly, deps);
  if (!embedding.ok) return embedding;
  const match: SearchMatch = request.any ? "any" : "all";
  const found = await searchMemory(opened.store, embedding.value, { ...request, match });
  if (!found.ok) return found;
  const { mode, keywordOnly, embedded, hits } = found.value;
  const counts = { mode, ...(keywordOnly !== undefined && { keywordOnly }), match, embedded };
  const audited = await opened.log.append("assessor", {
    action: "memory.searched",
    payload: { ...counts, hits: hits.length },
  });
  return audited.ok ? ok({ engagementId: opened.store.engagementId, ...counts, hits }) : audited;
}
