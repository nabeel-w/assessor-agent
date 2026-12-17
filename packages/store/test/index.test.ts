import { expect, test } from "bun:test";
import * as store from "#src/index.ts";

test("index exports the store, the layout, the tables other than audit and the migrations", () => {
  for (const name of [
    "openStore",
    "engagementPaths",
    "FILE_MODE",
    "FOLDER_MODE",
    "MIGRATIONS",
    "ENGAGEMENT_TABLE",
    "EVIDENCE_FILES_TABLE",
    "CHUNKS_TABLE",
    "INGEST_ATTEMPTS_TABLE",
    "SCOPE_MARKS_TABLE",
    "PROPOSALS_TABLE",
    "openSealedReader",
  ]) {
    expect(store).toHaveProperty(name);
  }
});

test("index does not export raw codecs, the migration runner, the database or the keys", () => {
  for (const name of [
    "defineTable",
    "encodeRow",
    "decodeRow",
    "migrate",
    "openDatabase",
    "storeKeys",
    "writeEncryptedFile",
    "readEncryptedFile",
    "AUDIT_TABLE",
    "TABLES",
    "writeAuditSeal",
    "sealWriterOf",
  ]) {
    expect(store).not.toHaveProperty(name);
  }
});

test("the store has no seal writer: only @aa/store/audit writes the seal", async () => {
  const audit = await import("#src/audit.ts");
  expect(Object.keys(audit).sort()).toEqual(["AUDIT_TABLE", "writeAuditSeal"]);
});
