import { describe, expect, test } from "bun:test";
import { aaError, ChunkId, err, MemoryItemId } from "@aa/core";
import { MEMORY_ITEMS_TABLE } from "@aa/store";
import { errorCode, scanForCanaries, unwrap } from "@aa/store/testing";
import {
  addMemoryItem,
  decisionMemory,
  deleteMemoryItem,
  editMemoryItem,
  listMemory,
  rememberDecision,
} from "#src/index.ts";
import { memoryWorld } from "./support.ts";

const CANARY = "Canaryp3t3memorynote";
const NOTE = `This client's patching evidence is in the change tickets, not the policy. ${CANARY}`;

describe("memory items", () => {
  test("are added, listed, edited and deleted, each change audited first", async () => {
    const { context, store, events } = await memoryWorld();
    const note = unwrap(
      await addMemoryItem(context, { kind: "note", text: `  ${NOTE}  `, ismIds: ["ISM-1690"] }),
    );
    expect(note).toMatchObject({ kind: "note", text: NOTE, ismIds: ["ISM-1690"], revision: 1 });
    expect(note.createdAt).toBe("2026-12-16T09:30:00Z");
    const style = unwrap(await addMemoryItem(context, { kind: "style", text: "Say 'patched'." }));
    expect(unwrap(await listMemory(store))).toEqual([note, style]);
    expect(unwrap(await listMemory(store, { ismIds: ["ISM-1690"] }))).toEqual([note]);
    expect(unwrap(await listMemory(store, { kinds: ["style"] }))).toEqual([style]);

    const edited = unwrap(await editMemoryItem(context, note.id, { text: "Tickets hold it." }));
    expect(edited).toMatchObject({ id: note.id, text: "Tickets hold it.", revision: 2 });
    expect(edited.ismIds).toEqual(["ISM-1690"]);
    const relinked = unwrap(await editMemoryItem(context, note.id, { ismIds: ["ISM-1173"] }));
    expect(relinked).toMatchObject({ text: "Tickets hold it.", ismIds: ["ISM-1173"], revision: 3 });

    expect(unwrap(await deleteMemoryItem(context, style.id))).toEqual(style);
    expect(unwrap(await listMemory(store))).toEqual([relinked]);
    expect(events).toEqual([
      { action: "memory.added", payload: { id: note.id, kind: "note" } },
      { action: "memory.added", payload: { id: style.id, kind: "style" } },
      { action: "memory.edited", payload: { id: note.id, kind: "note" } },
      { action: "memory.edited", payload: { id: note.id, kind: "note" } },
      { action: "memory.deleted", payload: { id: style.id, kind: "style" } },
    ]);
  });

  test("are sealed: the note's text is nowhere on disk in clear", async () => {
    const { context, store, root } = await memoryWorld();
    unwrap(await addMemoryItem(context, { kind: "note", text: NOTE }));
    unwrap(store.checkpoint());
    expect((await scanForCanaries(root, [CANARY])).hits).toEqual([]);
    unwrap(await store.close());
    expect((await scanForCanaries(root, [CANARY])).hits).toEqual([]);
  });

  test("a decision becomes an item linked to its control and spans", async () => {
    const { context } = await memoryWorld();
    const span = { chunkId: ChunkId.generate(), start: 0, end: 7, quote: "Patches" };
    const item = unwrap(
      await rememberDecision(context, {
        ismId: "ISM-1690",
        action: "edit",
        outcome: "Ineffective",
        reason: "Only the policy says two weeks; the tickets show six.",
        spans: [span],
      }),
    );
    expect(item).toMatchObject({
      kind: "decision",
      ismIds: ["ISM-1690"],
      spans: [span],
      decision: { action: "edit", outcome: "Ineffective" },
    });
    const bare = decisionMemory({ ismId: "ISM-1173", action: "accept", outcome: "Effective" });
    expect(bare.text).toBe("Accepted: Effective");
  });

  test("refuses what is not valid, unknown ids, and a failed audit leaves memory as it was", async () => {
    const { context, store } = await memoryWorld();
    expect(errorCode(await addMemoryItem(context, { kind: "note", text: "   " }))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    const twice = { kind: "note" as const, text: "x", ismIds: ["ISM-1690", "ISM-1690"] };
    expect(errorCode(await addMemoryItem(context, twice))).toBe("USER_INVALID_ARGUMENT");
    // A decision item records its decision, and only a decision item does.
    expect(errorCode(await addMemoryItem(context, { kind: "decision", text: "x" }))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    const missing = MemoryItemId.generate();
    expect(errorCode(await editMemoryItem(context, missing, { text: "y" }))).toBe("USER_NOT_FOUND");
    expect(errorCode(await deleteMemoryItem(context, missing))).toBe("USER_NOT_FOUND");

    const note = unwrap(await addMemoryItem(context, { kind: "note", text: "Kept." }));
    const failing = { ...context, audit: async () => err(aaError("INTERNAL_IO", "synthetic")) };
    expect(errorCode(await deleteMemoryItem(failing, note.id))).toBe("INTERNAL_IO");
    expect(errorCode(await editMemoryItem(failing, note.id, { text: "Changed." }))).toBe(
      "INTERNAL_IO",
    );
    expect(errorCode(await addMemoryItem(failing, { kind: "note", text: "New." }))).toBe(
      "INTERNAL_IO",
    );
    expect(unwrap(await store.get(MEMORY_ITEMS_TABLE, note.id))).toEqual(note);
    expect(unwrap(await listMemory(store))).toHaveLength(1);
  });
});
