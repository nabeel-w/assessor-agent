import { describe, expect, test } from "bun:test";
import { Engagement, EvidenceFile, type RecordOf, type RecordSchema } from "@aa/core";
import { aeadKeyLabel, deriveAeadKey, importRootKey, KEY_BYTES, randomBytes } from "@aa/crypto";
import fc from "fast-check";
import { AUDIT_TABLE } from "#src/audit.ts";
import { decodeRow, defineTable, encodeRow, type SealedRow, type TableCodec } from "#src/codec.ts";
import { CHUNKS_TABLE, ENGAGEMENT_TABLE, EVIDENCE_FILES_TABLE } from "#src/tables.ts";
import { chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, unwrap } from "./support/session.ts";

const rowKey = async (table: string) => {
  const root = unwrap(await importRootKey(randomBytes(KEY_BYTES)));
  return unwrap(await deriveAeadKey(root, aeadKeyLabel.row(table)));
};

async function roundTrip<S extends RecordSchema>(table: TableCodec<S>, record: RecordOf<S>) {
  const key = await rowKey(table.table);
  const row = unwrap(await encodeRow(table, key, record));
  return { key, row, decoded: unwrap(await decodeRow(table, key, row)) };
}

describe("table codecs derived from the core schemas", () => {
  test("columns are the schema's fields in snake case; only fields marked in clear stay plain", () => {
    const plain = (table: TableCodec<RecordSchema>) =>
      table.columns.filter((column) => !column.encrypted).map((column) => column.name);
    expect(plain(ENGAGEMENT_TABLE)).toEqual(["id", "classification", "ism_version", "created_at"]);
    expect(plain(EVIDENCE_FILES_TABLE)).toEqual(["id", "blob_id", "ingested_at", "parse_status"]);
    expect(plain(CHUNKS_TABLE)).toEqual(["id", "file_id"]);
    expect(EVIDENCE_FILES_TABLE.columns.map((column) => column.name)).toContain("original_path");
  });

  test("a table, its column list and each column are frozen", () => {
    for (const table of [ENGAGEMENT_TABLE, EVIDENCE_FILES_TABLE, CHUNKS_TABLE, AUDIT_TABLE]) {
      expect(Object.isFrozen(table)).toBe(true);
      expect(Object.isFrozen(table.columns)).toBe(true);
      expect(table.columns.every((column) => Object.isFrozen(column))).toBe(true);
    }
  });

  test("a field nobody marked is encrypted: the mark fails closed", () => {
    const notes = Engagement.pick({ id: true }).extend({ extraNote: Engagement.shape.name });
    expect(defineTable("notes", 1, notes).columns).toEqual([
      { field: "id", name: "id", encrypted: false, padFloor: 32 },
      { field: "extraNote", name: "extra_note", encrypted: true, padFloor: 32 },
    ]);
  });

  test("defining a table without a plain id or with a bad name throws, as a programmer error", () => {
    const encryptedId = Engagement.extend({ id: Engagement.shape.name });
    expect(() => defineTable("notes", 1, encryptedId)).toThrow(TypeError);
    expect(() => defineTable("notes", 1, Engagement.omit({ id: true }))).toThrow(TypeError);
    const ok = Engagement.pick({ id: true });
    for (const name of ["Notes", "no tes", "notes;--", ""]) {
      expect(() => defineTable(name, 1, ok)).toThrow(TypeError);
    }
    expect(() => defineTable("notes", 0, ok)).toThrow(TypeError);
  });

  test("a table with no encrypted field, or a bad padding floor, throws as a programmer error", () => {
    const allClear = Engagement.pick({ id: true, classification: true });
    expect(() => defineTable("notes", 1, allClear)).toThrow(TypeError);
    for (const floor of [0, 31, 48, 1536.5, 3000]) {
      expect(() => defineTable("notes", 1, Engagement, { padFloor: { name: floor } })).toThrow(
        TypeError,
      );
    }
    expect(() => defineTable("notes", 1, Engagement, { padFloor: { id: 64 } })).toThrow(TypeError);
    expect(defineTable("notes", 1, Engagement, { padFloor: { name: 2048 } }).columns[1]).toEqual({
      field: "name",
      name: "name",
      encrypted: true,
      padFloor: 2048,
    });
  });

  test("every table round-trips its records, an absent optional field included", async () => {
    const evidence = evidenceRecord();
    const { cellRange: _absent, ...chunk } = { ...chunkRecord(evidence.id), cellRange: "A1" };
    for (const [table, record] of [
      [ENGAGEMENT_TABLE, engagementRecord()],
      [EVIDENCE_FILES_TABLE, evidence],
      [CHUNKS_TABLE, chunk],
    ] as const) {
      const { decoded } = await roundTrip(table as TableCodec<RecordSchema>, record);
      expect(decoded).toEqual(record);
    }
  });

  test("encrypted columns are sealed blobs, absent values included", async () => {
    const evidence = evidenceRecord();
    const { page: _page, lineStart: _start, lineEnd: _end, ...chunk } = chunkRecord(evidence.id);
    const { row } = await roundTrip(CHUNKS_TABLE, chunk);
    for (const column of CHUNKS_TABLE.columns) {
      if (column.encrypted) expect(row[column.name]).toBeInstanceOf(Uint8Array);
    }
    expect(row.id).toBe(chunk.id);
    expect(row.file_id).toBe(evidence.id);
  });

  test("a record that does not match its schema is refused before anything is sealed", async () => {
    const key = await rowKey("evidence_files");
    const bad = { ...evidenceRecord(), sha256: "not a digest" };
    expect(errorCode(await encodeRow(EVIDENCE_FILES_TABLE, key, bad))).toBe(
      "USER_INVALID_ARGUMENT",
    );
  });

  test("fast-check: any valid evidence record round-trips", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1 }), fc.nat(), async (path, size) => {
        const record = EvidenceFile.parse({ ...evidenceRecord(path), sizeBytes: size });
        expect((await roundTrip(EVIDENCE_FILES_TABLE, record)).decoded).toEqual(record);
      }),
      { numRuns: 50 },
    );
  });
});

describe("decoding refuses a changed row", () => {
  const encoded = async () => {
    const evidence = evidenceRecord();
    const one = await roundTrip(EVIDENCE_FILES_TABLE, evidence);
    const other = unwrap(await encodeRow(EVIDENCE_FILES_TABLE, one.key, evidenceRecord()));
    return { ...one, other };
  };
  const decode = async (key: Awaited<ReturnType<typeof rowKey>>, row: SealedRow) =>
    errorCode(await decodeRow(EVIDENCE_FILES_TABLE, key, row));

  test("a value moved to another column of the same row", async () => {
    const { key, row } = await encoded();
    expect(await decode(key, { ...row, original_path: row.media_type ?? null })).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
  });

  test("a value moved from another row", async () => {
    const { key, row, other } = await encoded();
    expect(await decode(key, { ...row, sha256: other.sha256 ?? null })).toBe(
      "SECURITY_DECRYPT_FAILED",
    );
  });

  test("another row's id on this row's values", async () => {
    const { key, row, other } = await encoded();
    expect(await decode(key, { ...row, id: other.id ?? null })).toBe("SECURITY_DECRYPT_FAILED");
  });

  test("a malformed row id is refused before associated data is built, as a Result", async () => {
    const { key, row } = await encoded();
    for (const id of ["0|x", "../x", "", null, 7, String(row.id).toUpperCase()]) {
      expect(await decode(key, { ...row, id })).toBe("SECURITY_TAMPER_DETECTED");
    }
  });

  test("an encrypted column that is not a blob, or a plain column that breaks the schema", async () => {
    const { key, row } = await encoded();
    expect(await decode(key, { ...row, sha256: "a".repeat(64) })).toBe("SECURITY_TAMPER_DETECTED");
    expect(await decode(key, { ...row, sha256: null })).toBe("SECURITY_TAMPER_DETECTED");
    expect(await decode(key, { ...row, parse_status: "approved" })).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
  });

  test("a row read under another table's key", async () => {
    const { row } = await encoded();
    expect(await decode(await rowKey("chunks"), row)).toBe("SECURITY_DECRYPT_FAILED");
  });

  test("a row sealed under another row format version", async () => {
    const { key, row } = await encoded();
    const v2 = defineTable("evidence_files", 2, EvidenceFile);
    expect(errorCode(await decodeRow(v2, key, row))).toBe("SECURITY_DECRYPT_FAILED");
  });
});
