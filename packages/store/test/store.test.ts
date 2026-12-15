import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { EngagementId } from "@aa/core";
import { CHUNKS_TABLE, ENGAGEMENT_TABLE, EVIDENCE_FILES_TABLE, openStore } from "#src/index.ts";
import { chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, newSession, newStore, tempDataRoot, unwrap } from "./support/session.ts";

describe("engagement store rows", () => {
  test("insert, get and remove a record", async () => {
    const { store } = await newStore();
    const record = engagementRecord();
    unwrap(await store.insert(ENGAGEMENT_TABLE, record));
    expect(unwrap(await store.get(ENGAGEMENT_TABLE, record.id))).toEqual(record);
    expect(unwrap(store.remove(ENGAGEMENT_TABLE, record.id))).toBe(true);
    expect(unwrap(store.remove(ENGAGEMENT_TABLE, record.id))).toBe(false);
    expect(unwrap(await store.get(ENGAGEMENT_TABLE, record.id))).toBeNull();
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
    const [a, b] = [engagementRecord(), engagementRecord()];
    unwrap(await store.insert(ENGAGEMENT_TABLE, a));
    unwrap(await store.insert(ENGAGEMENT_TABLE, b));
    unwrap(await store.close());
    const db = new Database(store.paths.database);
    db.query(
      "UPDATE engagement SET name = (SELECT name FROM engagement WHERE id = $b) WHERE id = $a",
    ).run({
      $a: a.id,
      $b: b.id,
    });
    db.close();
    const reopened = unwrap(await openStore(dirname(dirname(store.paths.root)), session));
    expect(errorCode(await reopened.get(ENGAGEMENT_TABLE, a.id))).toBe("SECURITY_DECRYPT_FAILED");
    expect(unwrap(await reopened.get(ENGAGEMENT_TABLE, b.id))).toEqual(b);
    unwrap(await reopened.close());
  });
});

describe("opening and closing", () => {
  test("data survives close and reopen with the same session", async () => {
    const session = await newSession();
    const root = await tempDataRoot();
    const first = unwrap(await openStore(root, session));
    const record = engagementRecord();
    unwrap(await first.insert(ENGAGEMENT_TABLE, record));
    unwrap(await first.close());
    unwrap(await first.close());
    expect(errorCode(await first.insert(ENGAGEMENT_TABLE, engagementRecord()))).toBe(
      "INTERNAL_UNEXPECTED",
    );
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
