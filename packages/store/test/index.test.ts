import { expect, test } from "bun:test";
import * as store from "#src/index.ts";

test("index exports the store, the layout, the tables and the migrations", () => {
  for (const name of [
    "openStore",
    "engagementPaths",
    "FILE_MODE",
    "FOLDER_MODE",
    "MIGRATIONS",
    "TABLES",
    "ENGAGEMENT_TABLE",
    "EVIDENCE_FILES_TABLE",
    "CHUNKS_TABLE",
    "AUDIT_TABLE",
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
  ]) {
    expect(store).not.toHaveProperty(name);
  }
});
