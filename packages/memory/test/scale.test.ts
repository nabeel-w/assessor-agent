import { describe, expect, test } from "bun:test";
import { MAX_MEMORY_ITEMS, MemoryItem, MemoryItemId, ModelName, type RecordOf } from "@aa/core";
import { parseQuery } from "@aa/search";
import { wordEmbedder } from "@aa/search/testing";
import { MEMORY_ITEMS_TABLE, tableRecord } from "@aa/store";
import { unwrap } from "@aa/store/testing";
import { searchMemory } from "#src/index.ts";
import { CLOCK_AT, memoryWorld } from "./support.ts";

/**
 * Memory has no on-disk index: every search decrypts and tokenises every item, and lists every
 * stored vector (BUILD-SPEC, Engagement memory). This keeps that design within budget at the
 * 10,000-item cap (issue #146). Measured on a 4-core host: about 4.8 s keyword and 6 s hybrid,
 * nearly all of it decrypting the items (decision 0008). The budgets are about three times that,
 * so only a real regression fails them. Synthetic notes only (guardrail 6).
 */
const KEYWORD_BUDGET_MS = 15_000;
const HYBRID_BUDGET_MS = 20_000;
const TOPICS = ["patching", "backups", "logging", "firewall", "identity", "encryption"];

const note = (i: number): RecordOf<typeof MemoryItem> =>
  MemoryItem.parse({
    id: MemoryItemId.generate(),
    kind: "note",
    text: `Synthetic note ${i} on ${TOPICS[i % TOPICS.length]}: evidence is in ticket ${i}.`,
    ismIds: [],
    spans: [],
    createdAt: CLOCK_AT,
    updatedAt: CLOCK_AT,
    revision: 1,
  });

async function timed<T>(run: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = performance.now();
  const value = await run();
  return { value, ms: performance.now() - started };
}

describe("memory search at the 10,000-item cap", () => {
  test("keyword and hybrid searches stay within budget", async () => {
    const { store } = await memoryWorld();
    for (let start = 0; start < MAX_MEMORY_ITEMS; start += 1000) {
      const rows = Array.from({ length: 1000 }, (_, i) => note(start + i));
      unwrap(await store.insertAll(rows.map((row) => tableRecord(MEMORY_ITEMS_TABLE, row))));
    }
    const request = {
      query: unwrap(parseQuery("backups evidence")),
      text: "backups evidence",
      match: "all" as const,
      limit: 10,
    };
    const keyword = await timed(() => searchMemory(store, { reason: "requested" }, request));
    expect(unwrap(keyword.value).hits).toHaveLength(10);
    expect(keyword.ms).toBeLessThan(KEYWORD_BUDGET_MS);

    const embedding = { embedder: wordEmbedder().embedder, model: ModelName.parse("synthetic") };
    // The first hybrid search embeds every item; the one after reads the stored vectors.
    const first = unwrap(await searchMemory(store, embedding, request));
    expect(first).toMatchObject({ mode: "hybrid", embedded: MAX_MEMORY_ITEMS });
    const hybrid = await timed(() => searchMemory(store, embedding, request));
    expect(unwrap(hybrid.value)).toMatchObject({ mode: "hybrid", embedded: 0 });
    expect(hybrid.ms).toBeLessThan(HYBRID_BUDGET_MS);
  }, 240_000);
});
