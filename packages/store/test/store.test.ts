import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { EngagementId, RfiId } from "@aa/core";
import { AUDIT_TABLE } from "#src/audit.ts";
import {
  CHUNKS_TABLE,
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  openStore,
  RFIS_TABLE,
} from "#src/index.ts";
import { auditRecord, chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, newSession, newStore, tempDataRoot, unwrap } from "./support/session.ts";

describe("engagement store rows", () => {
  test("insert, get and remove a record", async () => {
    const { store, session } = await newStore();
    const record = engagementRecord("Synthetic Pty Ltd", session.engagementId);
    unwrap(await store.insert(ENGAGEMENT_TABLE, record));
    expect(unwrap(await store.get(ENGAGEMENT_TABLE, record.id))).toEqual(record);
    expect(unwrap(store.remove(ENGAGEMENT_TABLE, record.id))).toBe(true);
    expect(unwrap(store.remove(ENGAGEMENT_TABLE, record.id))).toBe(false);
    expect(unwrap(await store.get(ENGAGEMENT_TABLE, record.id))).toBeNull();
    unwrap(await store.close());
  });

  test("update writes a record over the row with its id, in place; never the audit log", async () => {
    const { store } = await newStore();
    const rfi = {
      id: RfiId.generate(),
      ismIds: [],
      question: "Synthetic question?",
      status: "open" as const,
      raisedAt: "2026-12-01",
    };
    expect(unwrap(await store.update(RFIS_TABLE, rfi))).toBe(false);
    unwrap(await store.insert(RFIS_TABLE, rfi));
    const answered = { ...rfi, status: "answered" as const, answer: "Synthetic answer." };
    expect(unwrap(await store.update(RFIS_TABLE, answered))).toBe(true);
    expect(unwrap(await store.list(RFIS_TABLE))).toEqual([answered]);
    const closedNoDate = { ...answered, status: "closed" as const };
    expect(errorCode(await store.update(RFIS_TABLE, closedNoDate))).toBe("USER_INVALID_ARGUMENT");
    const entry = auditRecord();
    unwrap(await store.insert(AUDIT_TABLE, entry));
    expect(errorCode(await store.update(AUDIT_TABLE, { ...entry, prevHash: "0".repeat(64) }))).toBe(
      "USER_CONFLICT",
    );
    unwrap(await store.close());
  });

  test("update reseals a stored row in place, and is false when there is none", async () => {
    const { store } = await newStore();
    const evidence = evidenceRecord();
    const chunk = chunkRecord(evidence.id);
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, evidence));
    unwrap(await store.insert(CHUNKS_TABLE, chunk));
    const edited = { ...chunk, text: "Patches are applied daily.", page: 4 };
    expect(unwrap(await store.update(CHUNKS_TABLE, edited))).toBe(true);
    expect(unwrap(await store.get(CHUNKS_TABLE, chunk.id))).toEqual(edited);
    expect(unwrap(await store.update(CHUNKS_TABLE, chunkRecord(evidence.id)))).toBe(false);
    const invalid = { ...edited, tokens: -1 };
    expect(errorCode(await store.update(CHUNKS_TABLE, invalid))).toBe("USER_INVALID_ARGUMENT");
    unwrap(await store.close());
  });

  test("a second row with the same id, or a chunk of an unknown file, is USER_CONFLICT", async () => {
    const { store } = await newStore();
    const evidence = evidenceRecord();
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, evidence));
    expect(errorCode(await store.insert(EVIDENCE_FILES_TABLE, evidence))).toBe("USER_CONFLICT");
    const orphan = chunkRecord(evidenceRecord().id);
    expect(errorCode(await store.insert(CHUNKS_TABLE, orphan))).toBe("USER_CONFLICT");
    unwrap(await store.close());
  });

  test("removing a file removes its chunks (foreign keys are on)", async () => {
    const { store } = await newStore();
    const evidence = evidenceRecord();
    const chunk = chunkRecord(evidence.id);
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, evidence));
    unwrap(await store.insert(CHUNKS_TABLE, chunk));
    unwrap(store.remove(EVIDENCE_FILES_TABLE, evidence.id));
    expect(unwrap(await store.get(CHUNKS_TABLE, chunk.id))).toBeNull();
    unwrap(await store.close());
  });

  test("an id of the wrong form is refused before any SQL runs", async () => {
    const { store } = await newStore();
    for (const id of ["1 OR 1=1", "", EngagementId.generate().toUpperCase()]) {
      expect(errorCode(await store.get(ENGAGEMENT_TABLE, id))).toBe("USER_INVALID_ARGUMENT");
      expect(errorCode(store.remove(ENGAGEMENT_TABLE, id))).toBe("USER_INVALID_ARGUMENT");
    }
    unwrap(await store.close());
  });

  test("a row changed on disk is reported, not thrown", async () => {
    const { store, session } = await newStore();
    const [a, b] = [evidenceRecord("a.docx"), evidenceRecord("b.docx")];
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, a));
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, b));
    unwrap(await store.close());
    const db = new Database(store.paths.database);
    db.query(
      "UPDATE evidence_files SET original_path = (SELECT original_path FROM evidence_files WHERE id = $b) WHERE id = $a",
    ).run({ $a: a.id, $b: b.id });
    db.close();
    const reopened = unwrap(await openStore(dirname(dirname(store.paths.root)), session));
    expect(errorCode(await reopened.get(EVIDENCE_FILES_TABLE, a.id))).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
    expect(unwrap(await reopened.get(EVIDENCE_FILES_TABLE, b.id))).toEqual(b);
    unwrap(await reopened.close());
  });

  test("the engagement row is only ever the open engagement's", async () => {
    const { store, session } = await newStore();
    expect(errorCode(await store.insert(ENGAGEMENT_TABLE, engagementRecord()))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    unwrap(await store.insert(ENGAGEMENT_TABLE, engagementRecord("Own", session.engagementId)));
    unwrap(await store.close());
  });
});

describe("opening and closing", () => {
  test("data survives close and reopen with the same session", async () => {
    const session = await newSession();
    const root = await tempDataRoot();
    const first = unwrap(await openStore(root, session));
    const record = engagementRecord("Synthetic Pty Ltd", session.engagementId);
    unwrap(await first.insert(ENGAGEMENT_TABLE, record));
    unwrap(await first.close());
    unwrap(await first.close());
    expect(errorCode(await first.insert(ENGAGEMENT_TABLE, record))).toBe("INTERNAL_UNEXPECTED");
    const second = unwrap(await openStore(root, session));
    expect(unwrap(await second.get(ENGAGEMENT_TABLE, record.id))).toEqual(record);
    unwrap(await second.close());
  });

  test("a locked session cannot open a store", async () => {
    const session = await newSession();
    session.lock();
    expect(errorCode(await openStore(await tempDataRoot(), session))).toBe(
      "USER_ENGAGEMENT_LOCKED",
    );
  });

  test("a database from a newer version of aa is refused", async () => {
    const session = await newSession();
    const root = await tempDataRoot();
    unwrap(await unwrap(await openStore(root, session)).close());
    const path = join(root, "engagements", session.engagementId, "db.sqlite");
    const db = new Database(path);
    db.exec("PRAGMA user_version = 999");
    db.close();
    expect(errorCode(await openStore(root, session))).toBe("USER_CONFLICT");
  });
});
