import {
  type AssessmentOutcome,
  type AuditEvent,
  type AuditSink,
  aaError,
  type ClockPort,
  type DecisionAction,
  err,
  type IsmId,
  MAX_MEMORY_ITEMS,
  type MemoryDecision,
  MemoryItem,
  MemoryItemId,
  type MemoryKind,
  ok,
  type Result,
  type Span,
} from "@aa/core";
import { type EngagementStore, MEMORY_ITEMS_TABLE } from "@aa/store";

/** What changing memory needs: the open store, the clock and where its audit entries go. */
export interface MemoryContext {
  readonly store: EngagementStore;
  readonly clock: ClockPort;
  readonly audit: AuditSink;
}

/** A new item: its kind, its text and what it is linked to. */
export interface NewMemoryItem {
  readonly kind: MemoryKind;
  readonly text: string;
  readonly ismIds?: readonly IsmId[] | undefined;
  readonly spans?: readonly Span[] | undefined;
  readonly decision?: MemoryDecision | undefined;
}

/** What an edit may change: the text, and the controls the item is linked to. */
export interface MemoryChange {
  readonly text?: string | undefined;
  readonly ismIds?: readonly IsmId[] | undefined;
}

/** An assessor's decision on a control's proposal, with the reason they typed (FR-30). */
export interface DecisionInput {
  readonly ismId: IsmId;
  readonly action: DecisionAction;
  readonly outcome: AssessmentOutcome;
  /** The assessor's reason; when they gave none, the item says what was decided. */
  readonly reason?: string | undefined;
  readonly spans?: readonly Span[] | undefined;
}

const INVALID = aaError("USER_INVALID_ARGUMENT", "The memory item is not valid");
const NOT_FOUND = aaError("USER_NOT_FOUND", "There is no memory item with this id");
const FULL = aaError(
  "USER_CONFLICT",
  `The engagement's memory holds ${MAX_MEMORY_ITEMS} items; delete some before adding more`,
);

const ACTED: Readonly<Record<DecisionAction, string>> = {
  accept: "Accepted",
  edit: "Edited",
  reject: "Rejected",
};

/**
 * The memory item a decision becomes (BUILD-SPEC, Engagement memory): the reason the assessor
 * typed, linked to the control and the evidence spans, with what was decided.
 */
export function decisionMemory(decision: DecisionInput): NewMemoryItem {
  const reason = decision.reason?.trim() ?? "";
  const said = `${ACTED[decision.action]}: ${decision.outcome}`;
  return {
    kind: "decision",
    text: reason === "" ? said : reason,
    ismIds: [decision.ismId],
    spans: decision.spans,
    decision: { action: decision.action, outcome: decision.outcome },
  };
}

const checked = (item: unknown): Result<MemoryItem> => {
  const parsed = MemoryItem.safeParse(item);
  return parsed.success ? ok(parsed.data) : err(INVALID);
};

/** The stored item with this id. */
async function stored(store: EngagementStore, id: MemoryItemId): Promise<Result<MemoryItem>> {
  const item = await store.get(MEMORY_ITEMS_TABLE, id);
  if (!item.ok) return item;
  return item.value === null ? err(NOT_FOUND) : ok(item.value);
}

/**
 * A new item, checked and not yet stored: refused once the engagement holds `MAX_MEMORY_ITEMS`.
 * Its caller records `memoryAdded` for it before storing it.
 */
export async function prepareMemoryItem(
  context: MemoryContext,
  input: NewMemoryItem,
): Promise<Result<MemoryItem>> {
  const now = context.clock.now().toString();
  const item = checked({
    id: MemoryItemId.generate(),
    kind: input.kind,
    text: input.text,
    ismIds: [...(input.ismIds ?? [])],
    spans: [...(input.spans ?? [])],
    ...(input.decision !== undefined && { decision: input.decision }),
    createdAt: now,
    updatedAt: now,
    revision: 1,
  });
  if (!item.ok) return item;
  const ids = await context.store.listFields(MEMORY_ITEMS_TABLE, ["id"]);
  if (!ids.ok) return ids;
  return ids.value.length >= MAX_MEMORY_ITEMS ? err(FULL) : item;
}

/** The audit event of a new item: which item and its kind, never its text. */
export const memoryAdded = ({ id, kind }: MemoryItem): AuditEvent => ({
  action: "memory.added",
  payload: { id, kind },
});

/**
 * Stores a new item, after `memory.added` is recorded (so the trail never misses an item), and
 * returns it. Refused once the engagement holds `MAX_MEMORY_ITEMS`.
 */
export async function addMemoryItem(
  context: MemoryContext,
  input: NewMemoryItem,
): Promise<Result<MemoryItem>> {
  const item = await prepareMemoryItem(context, input);
  if (!item.ok) return item;
  const audited = await context.audit(memoryAdded(item.value));
  if (!audited.ok) return audited;
  const inserted = await context.store.insert(MEMORY_ITEMS_TABLE, item.value);
  return inserted.ok ? item : inserted;
}

/** Records a decision in memory (FR-30): `addMemoryItem` of `decisionMemory`. */
export const rememberDecision = (
  context: MemoryContext,
  decision: DecisionInput,
): Promise<Result<MemoryItem>> => addMemoryItem(context, decisionMemory(decision));

/**
 * Changes an item's text or controls, records `memory.edited` and stores it as its next revision
 * (its embedding is then stale and is made again at the next search). Returns the new item.
 */
export async function editMemoryItem(
  context: MemoryContext,
  id: MemoryItemId,
  change: MemoryChange,
): Promise<Result<MemoryItem>> {
  const current = await stored(context.store, id);
  if (!current.ok) return current;
  const item = checked({
    ...current.value,
    ...(change.text !== undefined && { text: change.text }),
    ...(change.ismIds !== undefined && { ismIds: [...change.ismIds] }),
    updatedAt: context.clock.now().toString(),
    revision: current.value.revision + 1,
  });
  if (!item.ok) return item;
  const audited = await context.audit({
    action: "memory.edited",
    payload: { id, kind: item.value.kind },
  });
  if (!audited.ok) return audited;
  const updated = await context.store.update(MEMORY_ITEMS_TABLE, item.value);
  if (!updated.ok) return updated;
  return updated.value ? item : err(NOT_FOUND);
}

/**
 * Deletes an item and its embedding. `memory.deleted` is recorded first (BUILD-SPEC: deletes are
 * audited), so a delete can never be missing from the trail. Returns the item as it was.
 */
export async function deleteMemoryItem(
  context: MemoryContext,
  id: MemoryItemId,
): Promise<Result<MemoryItem>> {
  const current = await stored(context.store, id);
  if (!current.ok) return current;
  const audited = await context.audit({
    action: "memory.deleted",
    payload: { id, kind: current.value.kind },
  });
  if (!audited.ok) return audited;
  const removed = context.store.remove(MEMORY_ITEMS_TABLE, id);
  if (!removed.ok) return removed;
  return removed.value ? current : err(NOT_FOUND);
}

/** Which items to keep: of these kinds, linked to any of these controls. Absent keeps all. */
export interface MemoryFilter {
  readonly kinds?: readonly MemoryKind[] | undefined;
  readonly ismIds?: readonly IsmId[] | undefined;
}

/** True when `item` passes `filter`. */
export function keeps(filter: MemoryFilter, item: MemoryItem): boolean {
  const { kinds, ismIds } = filter;
  if (kinds !== undefined && !kinds.includes(item.kind)) return false;
  return ismIds === undefined || item.ismIds.some((ismId) => ismIds.includes(ismId));
}

/** The engagement's memory items that pass `filter`, oldest first. */
export async function listMemory(
  store: EngagementStore,
  filter: MemoryFilter = {},
): Promise<Result<MemoryItem[]>> {
  const items = await store.list(MEMORY_ITEMS_TABLE);
  return items.ok ? ok(items.value.filter((item) => keeps(filter, item))) : items;
}
