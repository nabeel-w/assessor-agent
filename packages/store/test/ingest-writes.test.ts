import { describe, expect, test } from "bun:test";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BlobId } from "@aa/core";
import { openDatabase } from "#src/database.ts";
import {
  CHUNKS_TABLE,
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  MIGRATIONS,
  tableRecord,
} from "#src/index.ts";
import { migrate, schemaVersion } from "#src/migrate.ts";
import { chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { bytesSource, errorCode, newStore, tempDataRoot, unwrap } from "./support/session.ts";

/** What ingest (P2-T6) needs of the store: batch inserts, listing and the evidence sweep. */
describe("insertAll", () => {
  test("stores an evidence file and its chunks together", async () => {
    const { store } = await newStore();
    const file = evidenceRecord();
    const chunks = [chunkRecord(file.id, "one"), chunkRecord(file.id, "two")];
    unwrap(
      await store.insertAll([
        tableRecord(EVIDENCE_FILES_TABLE, file),
        ...chunks.map((chunk) => tableRecord(CHUNKS_TABLE, chunk)),
      ]),
    );
    expect(unwrap(await store.list(EVIDENCE_FILES_TABLE))).toEqual([file]);
    expect(unwrap(await store.list(CHUNKS_TABLE))).toEqual(chunks);
    unwrap(await store.close());
  });

  test("stores nothing when one record fails, before or during the transaction", async () => {
    const { store } = await newStore();
    const file = evidenceRecord();
    const invalid = { ...chunkRecord(file.id), tokens: -1 };
    const before = await store.insertAll([
      tableRecord(EVIDENCE_FILES_TABLE, file),
      tableRecord(CHUNKS_TABLE, invalid),
    ]);
    expect(errorCode(before)).toBe("USER_INVALID_ARGUMENT");
    const repeated = chunkRecord(file.id);
    const during = await store.insertAll([
      tableRecord(EVIDENCE_FILES_TABLE, file),
      tableRecord(CHUNKS_TABLE, repeated),
      tableRecord(CHUNKS_TABLE, repeated),
    ]);
    expect(errorCode(during)).toBe("USER_CONFLICT");
    expect(unwrap(await store.list(EVIDENCE_FILES_TABLE))).toEqual([]);
    expect(unwrap(await store.list(CHUNKS_TABLE))).toEqual([]);
    unwrap(await store.close());
  });

  test("refuses another engagement's row and works only while unlocked", async () => {
    const { store, session } = await newStore();
    const foreign = tableRecord(ENGAGEMENT_TABLE, engagementRecord());
    expect(errorCode(await store.insertAll([foreign]))).toBe("USER_INVALID_ARGUMENT");
    session.lock();
    const file = tableRecord(EVIDENCE_FILES_TABLE, evidenceRecord());
    expect(errorCode(await store.insertAll([file]))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await store.list(EVIDENCE_FILES_TABLE))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(await store.sweepEvidence())).toBe("USER_ENGAGEMENT_LOCKED");
    await store.close();
  });
});

describe("list", () => {
  test("refuses a table that is not one of the store's own", async () => {
    const { store } = await newStore();
    expect(errorCode(await store.list({ ...EVIDENCE_FILES_TABLE }))).toBe("INTERNAL_UNEXPECTED");
    unwrap(await store.close());
  });

  test("returns the records in id order, which is creation order", async () => {
    const { store } = await newStore();
    const files = [evidenceRecord("a"), evidenceRecord("b"), evidenceRecord("c")];
    for (const file of files.toReversed()) {
      unwrap(await store.insert(EVIDENCE_FILES_TABLE, file));
    }
    expect(unwrap(await store.list(EVIDENCE_FILES_TABLE))).toEqual(files);
    unwrap(await store.close());
  });

  test("listFields reads only the fields asked for, and those kept in clear", async () => {
    const { store } = await newStore();
    const files = [evidenceRecord("a"), evidenceRecord("b")];
    for (const file of files) unwrap(await store.insert(EVIDENCE_FILES_TABLE, file));
    const listed = unwrap(await store.listFields(EVIDENCE_FILES_TABLE, ["originalPath", "sha256"]));
    expect(listed).toEqual(
      files.map(({ id, blobId, originalPath, sha256, ingestedAt, parseStatus }) => ({
        id,
        blobId,
        originalPath,
        sha256,
        ingestedAt,
        parseStatus,
      })),
    );
    expect(errorCode(await store.listFields({ ...EVIDENCE_FILES_TABLE }, ["sha256"]))).toBe(
      "INTERNAL_UNEXPECTED",
    );
    unwrap(await store.close());
  });
});

describe("sweepEvidence", () => {
  test("removes partial and unreferenced copies, keeps referenced ones and other names", async () => {
    const { store } = await newStore();
    const kept = evidenceRecord();
    unwrap(await store.writeEvidence(kept.blobId, bytesSource(new Uint8Array([1]))));
    unwrap(await store.insert(EVIDENCE_FILES_TABLE, kept));
    const orphan = BlobId.generate();
    unwrap(await store.writeEvidence(orphan, bytesSource(new Uint8Array([2]))));
    const crashed = BlobId.generate();
    const folder = store.paths.evidence;
    await writeFile(join(folder, `${crashed}.enc.partial`), "x");
    await writeFile(join(folder, `${kept.blobId}.enc.partial`), "x");
    await writeFile(join(folder, "notes.txt"), "not the store's");
    await mkdir(join(folder, "nested"));

    const removed = unwrap(await store.sweepEvidence()).toSorted();
    expect(removed).toEqual([orphan, crashed].toSorted());
    expect((await readdir(folder)).toSorted()).toEqual(
      [`${kept.blobId}.enc`, "nested", "notes.txt"].toSorted(),
    );
    expect(unwrap(await store.sweepEvidence())).toEqual([]);
    unwrap(await store.close());
  });
});

describe("migration 3", () => {
  test("rebuilds the evidence tables only while they are empty, up and down", async () => {
    const db = unwrap(openDatabase(join(await tempDataRoot(), "db.sqlite")));
    unwrap(migrate(db, MIGRATIONS, 2));
    db.query("INSERT INTO evidence_files VALUES ('f', 'b', x'', x'', x'', x'', 't', 's')").run();
    expect(errorCode(migrate(db, MIGRATIONS))).toBe("INTERNAL_IO");
    expect(schemaVersion(db)).toBe(2);
    db.query("DELETE FROM evidence_files").run();
    expect(unwrap(migrate(db, MIGRATIONS, 3))).toBe(3);

    const row = `INSERT INTO evidence_files
      VALUES ('f', 'b', x'', x'', x'', x'', 't', 's', x'', x'', x'', x'')`;
    db.query(row).run();
    expect(errorCode(migrate(db, MIGRATIONS, 2))).toBe("INTERNAL_IO");
    expect(schemaVersion(db)).toBe(3);
    db.query("DELETE FROM evidence_files").run();
    expect(unwrap(migrate(db, MIGRATIONS, 2))).toBe(2);
    db.close();
  });

  test("leaves no guard table behind", async () => {
    const db = unwrap(openDatabase(join(await tempDataRoot(), "db.sqlite")));
    unwrap(migrate(db, MIGRATIONS));
    expect(db.query("SELECT name FROM temp.sqlite_schema").values()).toEqual([]);
    db.close();
  });
});

describe("migration 4", () => {
  test("adds the ingest attempts table beside rows that exist, and drops it going down", async () => {
    const db = unwrap(openDatabase(join(await tempDataRoot(), "db.sqlite")));
    unwrap(migrate(db, MIGRATIONS, 3));
    const row = `INSERT INTO evidence_files
      VALUES ('f', 'b', x'', x'', x'', x'', 't', 's', x'', x'', x'', x'')`;
    db.query(row).run();
    expect(unwrap(migrate(db, MIGRATIONS, 4))).toBe(4);
    db.query("INSERT INTO ingest_attempts VALUES ('a', x'', x'', x'')").run();
    expect(db.query("SELECT count(*) FROM evidence_files").values()).toEqual([[1]]);
    expect(unwrap(migrate(db, MIGRATIONS, 3))).toBe(3);
    expect(db.query("SELECT name FROM sqlite_schema WHERE name = 'ingest_attempts'").all()).toEqual(
      [],
    );
    db.close();
  });
});
