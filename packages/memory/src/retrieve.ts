import { type IsmId, type MemoryItem, ok, type Result } from "@aa/core";
import { type KeywordQuery, tokenise } from "@aa/search";
import { type EngagementStore, MAX_QUERY_TOKENS } from "@aa/store";
import { listMemory } from "#src/items.ts";
import { type MemoryEmbedding, searchMemory } from "#src/search.ts";

/** The control the agent is about to propose for: its id and its statement. */
export interface ControlInQuestion {
  readonly ismId: IsmId;
  readonly statement: string;
}

/** Items the agent reads per control by default (BUILD-SPEC, model-facing context budget). */
export const MEMORY_PER_CONTROL = 5;

/** The statement's distinct words as an any-word query, at most `MAX_QUERY_TOKENS` of them. */
function statementQuery(statement: string): KeywordQuery {
  const terms = [...new Set(tokenise(statement).map((token) => token.text))];
  return { terms: terms.slice(0, MAX_QUERY_TOKENS), phrases: [] };
}

/**
 * The memory items the agent retrieves before proposing for a control (BUILD-SPEC, Engagement
 * memory), so a correction made on one control shapes later ones: the items linked to the
 * control, most recently changed first, then the best other items for its statement (any word,
 * hybrid when `embedding` names a model), up to `limit`.
 */
export async function memoryForControl(
  store: EngagementStore,
  embedding: MemoryEmbedding,
  control: ControlInQuestion,
  limit = MEMORY_PER_CONTROL,
): Promise<Result<MemoryItem[]>> {
  const linked = await listMemory(store, { ismIds: [control.ismId] });
  if (!linked.ok) return linked;
  const chosen = linked.value
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    .slice(0, limit);
  const query = statementQuery(control.statement);
  if (chosen.length === limit || query.terms.length === 0) return ok(chosen);
  const found = await searchMemory(store, embedding, {
    query,
    text: control.statement,
    match: "any",
    limit: limit + chosen.length,
  });
  if (!found.ok) return found;
  const seen = new Set(chosen.map((item) => item.id));
  for (const { item } of found.value.hits) {
    if (chosen.length === limit) break;
    if (!seen.has(item.id)) chosen.push(item);
  }
  return ok(chosen);
}
