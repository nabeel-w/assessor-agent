import { describe, expect, test } from "bun:test";
import { copyFile } from "node:fs/promises";
import type { Chunk } from "@aa/core";
import { CHUNKS_TABLE, EVIDENCE_FILES_TABLE } from "@aa/store";
import { chunkRecord, evidenceRecord, type RawStatement } from "@aa/store/testing";
import { DIGESTED_TABLES, lockedEvent } from "#src/index.ts";
import { type AuditedEngagement, auditedEngagement, openAgain, rawSql, unwrap } from "./support.ts";

/**
 * Issue #102: rows of the tables outside the audit log, replayed, rolled back or deleted on disk
 * while the engagement is locked, are caught at the next unlock against the digest the lock
 * recorded. Each case edits the closed database the way someone with file access could.
 */

interface Locked {
  readonly audited: AuditedEngagement;
  readonly chunks: readonly Chunk[];
  /** A copy of the database as it stood at the first lock, before the second session. */
  readonly older: string;
}

/** Ends a session the way `aa` does: the lock records the rows, then the store closes. */
async function lockAndClose(engagement: Pick<AuditedEngagement, "store" | "log">) {
  unwrap(await engagement.log.append("system", unwrap(lockedEvent(engagement.store, "exit"))));
  unwrap(await engagement.store.close());
}

/**
 * Two sessions: the first stores a file and two chunks, the second rewrites the first chunk.
 * Each ends with a lock that records the rows.
 */
async function twoSessions(): Promise<Locked> {
  const audited = await auditedEngagement(1);
  const file = evidenceRecord();
  unwrap(await audited.store.insert(EVIDENCE_FILES_TABLE, file));
  const chunks = [chunkRecord(file.id, "first, as written"), chunkRecord(file.id, "second")];
  for (const chunk of chunks) unwrap(await audited.store.insert(CHUNKS_TABLE, chunk));
  await lockAndClose(audited);
  const older = `${audited.databasePath}.older`;
  await copyFile(audited.databasePath, older);
  const again = await openAgain(audited);
  const log = unwrap(again.log);
  const [first] = chunks;
  if (first === undefined) throw new Error("no chunk");
  unwrap(await again.store.update(CHUNKS_TABLE, { ...first, text: "first, as corrected" }));
  await lockAndClose({ store: again.store, log });
  return { audited, chunks, older };
}

/** Opens the log again as the next unlock would, closes the store, and returns the result. */
async function reopened(audited: AuditedEngagement) {
  const again = await openAgain(audited);
  unwrap(await again.store.close());
  return again.log;
}

test("an untouched engagement opens, and the lock recorded every digested table", async () => {
  const { audited } = await twoSessions();
  const again = await openAgain(audited);
  const log = unwrap(again.log);
  const event = unwrap(lockedEvent(again.store, "manual"));
  expect(event.payload.rows?.map((rows) => rows.table)).toEqual(
    DIGESTED_TABLES.map((table) => table.table),
  );
  expect(event.payload.rows?.find((rows) => rows.table === "chunks")?.count).toBe(2);
  unwrap(await log.append("system", event));
  unwrap(await again.store.close());
});

/** One edit on disk: a name, and the statements given the older copy and the chunks. */
type EditOf = (older: string, ids: readonly string[]) => RawStatement[];
type Edit = readonly [name: string, edit: EditOf];

const EDITS: readonly Edit[] = [
  [
    "a replayed row: the first chunk's older sealed version copied back",
    (older, [first = ""]) => [
      ["ATTACH $path AS old", { path: older }],
      ["DELETE FROM main.chunks WHERE id = $id", { id: first }],
      ["INSERT INTO main.chunks SELECT * FROM old.chunks WHERE id = $id", { id: first }],
    ],
  ],
  [
    "a rolled-back table: every chunk put back as it stood at the first lock",
    (older) => [
      ["ATTACH $path AS old", { path: older }],
      ["DELETE FROM main.chunks"],
      ["INSERT INTO main.chunks SELECT * FROM old.chunks"],
    ],
  ],
  [
    "a deleted row: the second chunk removed",
    (_, [, second = ""]) => [["DELETE FROM chunks WHERE id = $id", { id: second }]],
  ],
];

describe("a row changed on disk while locked is tampering at the next unlock", () => {
  test.each(EDITS)("%s", async (_, edit) => {
    const { audited, chunks, older } = await twoSessions();
    const ids = chunks.map((chunk) => chunk.id);
    rawSql(audited.databasePath, ...edit(older, ids));
    const log = await reopened(audited);
    expect(log.ok ? "" : log.error.code).toBe("SECURITY_TAMPER_DETECTED");
    expect(log.ok ? "" : log.error.message).toContain("rows were replayed, rolled back or deleted");
  });
});

test("rows are checked only after a clean lock: a crash leaves nothing to check", async () => {
  const { audited, chunks } = await twoSessions();
  const again = await openAgain(audited);
  const log = unwrap(again.log);
  // The session unlocks and then ends with no lock, as a crash would (decision 0006).
  const unlocked = { action: "engagement.unlocked", payload: { via: "keychain" } } as const;
  unwrap(await log.append("assessor", unlocked));
  unwrap(await again.store.close());
  rawSql(audited.databasePath, ["DELETE FROM chunks WHERE id = $id", { id: chunks[1]?.id ?? "" }]);
  expect((await reopened(audited)).ok).toBe(true);
});
