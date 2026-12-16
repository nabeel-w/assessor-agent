import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { copyFile } from "node:fs/promises";
import { dirname } from "node:path";
import { BlobId, EngagementId } from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import {
  CHUNKS_TABLE,
  ENGAGEMENT_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  openStore,
} from "#src/index.ts";
import { chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, newStore, reusableSession, tempDataRoot, unwrap } from "./support/session.ts";

/**
 * Review finding B2: someone who can write to the data folder edits clear columns with plain SQL.
 * Every clear column is bound into each encrypted cell of its row, so every such edit is caught.
 */
type Edit = readonly [sql: string, params: Record<string, string>];

async function editOnDisk(
  store: EngagementStore,
  session: EngagementSession,
  ...edits: readonly Edit[]
): Promise<EngagementStore> {
  unwrap(await store.close());
  const db = new Database(store.paths.database);
  for (const [sql, params] of edits) db.query(sql).run(params);
  db.close();
  return unwrap(await openStore(dirname(dirname(store.paths.root)), session));
}

async function twoFiles() {
  const { store, session } = await newStore();
  const [a, b] = [evidenceRecord("a.docx"), evidenceRecord("b.docx")];
  const chunk = chunkRecord(a.id);
  unwrap(await store.insert(EVIDENCE_FILES_TABLE, a));
  unwrap(await store.insert(EVIDENCE_FILES_TABLE, b));
  unwrap(await store.insert(CHUNKS_TABLE, chunk));
  return { store, session, a, b, chunk };
}

describe("a clear column changed on disk is detected", () => {
  test("blob ids swapped between two evidence files", async () => {
    const { store, session, a, b } = await twoFiles();
    const setBlob = "UPDATE evidence_files SET blob_id = $blob WHERE id = $id";
    const edited = await editOnDisk(
      store,
      session,
      [setBlob, { $blob: BlobId.generate(), $id: a.id }],
      [setBlob, { $blob: a.blobId, $id: b.id }],
      [setBlob, { $blob: b.blobId, $id: a.id }],
    );
    expect(errorCode(await edited.get(EVIDENCE_FILES_TABLE, a.id))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    expect(errorCode(await edited.get(EVIDENCE_FILES_TABLE, b.id))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    unwrap(await edited.close());
  });

  test("a chunk moved to another evidence file", async () => {
    const { store, session, b, chunk } = await twoFiles();
    const sql = "UPDATE chunks SET file_id = $b WHERE id = $c";
    const edited = await editOnDisk(store, session, [sql, { $b: b.id, $c: chunk.id }]);
    expect(errorCode(await edited.get(CHUNKS_TABLE, chunk.id))).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await edited.close());
  });

  test("an evidence file's state or ingest time changed", async () => {
    for (const [column, value] of [
      ["parse_status", "failed"],
      ["ingested_at", "2026-12-16T00:00:00.000Z"],
    ] as const) {
      const { store, session, a } = await twoFiles();
      const sql = `UPDATE evidence_files SET ${column} = $value WHERE id = $a`;
      const edited = await editOnDisk(store, session, [sql, { $value: value, $a: a.id }]);
      expect(errorCode(await edited.get(EVIDENCE_FILES_TABLE, a.id))).toBe(
        "SECURITY_TAMPER_DETECTED",
      );
      // Reading some fields still checks the clear columns every sealed cell is bound to.
      expect(errorCode(await edited.listFields(EVIDENCE_FILES_TABLE, ["sha256"]))).toBe(
        "SECURITY_TAMPER_DETECTED",
      );
      unwrap(await edited.close());
    }
  });

  test("a sealed cell swapped between rows is detected by listFields when it is read", async () => {
    const { store, session, a, b } = await twoFiles();
    const sql = (column: string) =>
      `UPDATE evidence_files SET ${column} = (SELECT ${column} FROM evidence_files WHERE id = $b) WHERE id = $a`;
    const edited = await editOnDisk(store, session, [sql("media_type"), { $a: a.id, $b: b.id }]);
    // The media type is not read, so this listing does not open it...
    expect(unwrap(await edited.listFields(EVIDENCE_FILES_TABLE, ["sha256"]))).toHaveLength(2);
    // ...and every listing that does, refuses it.
    expect(errorCode(await edited.listFields(EVIDENCE_FILES_TABLE, ["mediaType"]))).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
    expect(errorCode(await edited.list(EVIDENCE_FILES_TABLE))).toBe("SECURITY_DECRYPT_FAILED");
    unwrap(await edited.close());
  });

  test("the engagement's classification lowered from P to NC, or its ISM version changed", async () => {
    for (const [column, value] of [
      ["classification", "NC"],
      ["ism_version", "2025.12"],
      ["created_at", "2020-01-01T00:00:00.000Z"],
    ] as const) {
      const { store, session } = await newStore();
      const own = engagementRecord("Synthetic Pty Ltd", session.engagementId);
      unwrap(await store.insert(ENGAGEMENT_TABLE, own));
      const sql = `UPDATE engagement SET ${column} = $value WHERE id = $id`;
      const edited = await editOnDisk(store, session, [sql, { $value: value, $id: own.id }]);
      expect(errorCode(await edited.get(ENGAGEMENT_TABLE, own.id))).toBe(
        "SECURITY_TAMPER_DETECTED",
      );
      unwrap(await edited.close());
    }
  });

  test("another engagement's database copied in under the same key is refused", async () => {
    const { session } = await reusableSession();
    const other: EngagementSession = { ...session, engagementId: EngagementId.generate() };
    const root = await tempDataRoot();
    const first = unwrap(await openStore(root, session));
    const own = engagementRecord("Synthetic Pty Ltd", session.engagementId);
    unwrap(await first.insert(ENGAGEMENT_TABLE, own));
    unwrap(await first.close());
    const second = unwrap(await openStore(root, other));
    unwrap(await second.close());
    await copyFile(first.paths.database, second.paths.database);
    const reopened = unwrap(await openStore(root, other));
    expect(errorCode(await reopened.get(ENGAGEMENT_TABLE, own.id))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    unwrap(await reopened.close());
  });
});
