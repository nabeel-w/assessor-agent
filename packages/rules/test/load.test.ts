import { describe, expect, test } from "bun:test";
import { CHUNKS_TABLE, EVIDENCE_FILES_TABLE, openStore } from "@aa/store";
import {
  chunkRecord,
  errorCode,
  evidenceRecord,
  newSession,
  tempDataRoot,
  unwrap,
} from "@aa/store/testing";
import { loadRuleInput } from "#src/load.ts";

/** Synthetic records only (guardrail 6). */
async function openTestStore() {
  const session = await newSession();
  return { session, store: unwrap(await openStore(await tempDataRoot(), session)) };
}

describe("loadRuleInput", () => {
  test("gives every evidence file with its own chunks, in the order they were stored", async () => {
    const { store } = await openTestStore();
    const policy = evidenceRecord("policies/patching.docx");
    const empty = evidenceRecord("scans/console.png");
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, policy));
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, empty));
    const first = chunkRecord(policy.id, "Patches are applied weekly.");
    const second = chunkRecord(policy.id, "Exceptions need approval.");
    unwrap(await store.insert(CHUNKS_TABLE, first));
    unwrap(await store.insert(CHUNKS_TABLE, second));
    const input = unwrap(await loadRuleInput(store));
    expect(input.documents.map((d) => [d.file.originalPath, d.chunks.map((c) => c.text)])).toEqual([
      ["policies/patching.docx", ["Patches are applied weekly.", "Exceptions need approval."]],
      ["scans/console.png", []],
    ]);
    unwrap(await store.close());
  });

  test("a locked engagement gives no input", async () => {
    const { session, store } = await openTestStore();
    session.lock();
    expect(errorCode(await loadRuleInput(store))).toBe("USER_ENGAGEMENT_LOCKED");
  });
});
