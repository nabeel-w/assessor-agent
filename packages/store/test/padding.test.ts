import { describe, expect, test } from "bun:test";
import { type Chunk, type EvidenceFile, MediaType } from "@aa/core";
import {
  aeadKeyLabel,
  columnAssociatedData,
  deriveAeadKey,
  importRootKey,
  KEY_BYTES,
  open,
  randomBytes,
  seal,
} from "@aa/crypto";
import fc from "fast-check";
import { frameCell, isSizeClass, paddedLength, unframeCell } from "#src/cell.ts";
import { decodeRow, encodeRow, type SealedRow } from "#src/codec.ts";
import { CHUNKS_TABLE, ENGAGEMENT_TABLE, EVIDENCE_FILES_TABLE } from "#src/tables.ts";
import { chunkRecord, engagementRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, unwrap } from "./support/session.ts";

const root = unwrap(await importRootKey(randomBytes(KEY_BYTES)));
const keyOf = async (table: string) => unwrap(await deriveAeadKey(root, aeadKeyLabel.row(table)));
const keys = {
  engagement: await keyOf("engagement"),
  evidence_files: await keyOf("evidence_files"),
  chunks: await keyOf("chunks"),
};

const sizeOf = (row: SealedRow, column: string) => (row[column] as Uint8Array).byteLength;
const chunkRow = async (chunk: Chunk) => unwrap(await encodeRow(CHUNKS_TABLE, keys.chunks, chunk));
const evidenceRow = async (file: EvidenceFile) =>
  unwrap(await encodeRow(EVIDENCE_FILES_TABLE, keys.evidence_files, file));

/** Media types the parsers of BUILD-SPEC P2-T3 and the ingest of P2 will see. */
const PARSER_MEDIA_TYPES = [
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "message/rfc822",
  "application/vnd.ms-outlook",
  "image/png",
  "image/jpeg",
  "application/zip",
];

describe("size classes", () => {
  test("small values share the 32-byte class, then powers of two to 1 KiB, then KiB steps", () => {
    expect([0, 1, 4, 32].map((n) => paddedLength(n))).toEqual([32, 32, 32, 32]);
    expect([33, 64, 65, 300, 1024].map((n) => paddedLength(n))).toEqual([64, 64, 128, 512, 1024]);
    expect([1025, 2048, 2049].map((n) => paddedLength(n))).toEqual([2048, 2048, 3072]);
    expect(paddedLength(10, 256)).toBe(256);
    expect(paddedLength(300, 256)).toBe(512);
    expect([32, 64, 1024, 2048, 3072].every(isSizeClass)).toBe(true);
    expect([0, 16, 48, 1536, 1.5].some(isSizeClass)).toBe(false);
  });

  test("fast-check: padding is bounded and every value fits its class", () => {
    fc.assert(
      fc.property(fc.nat({ max: 1 << 20 }), (n) => {
        const padded = paddedLength(n);
        expect(padded).toBeGreaterThanOrEqual(Math.max(n, 32));
        expect(padded - n).toBeLessThanOrEqual(Math.max(32, Math.min(n, 1024)));
      }),
    );
  });

  test("fast-check: a framed value unframes to itself under the same binding", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 32, maxLength: 32 }), fc.json(), (binding, json) => {
        const value = new TextEncoder().encode(json);
        const framed = frameCell(binding, value, 32);
        expect(Buffer.from(unwrap(unframeCell(framed, binding, 32)))).toEqual(Buffer.from(value));
      }),
    );
  });

  test("malformed padding or a foreign binding is SECURITY_TAMPER_DETECTED", () => {
    const binding = new Uint8Array(32).fill(1);
    const value = new TextEncoder().encode('"x"');
    const framed = frameCell(binding, value, 32);
    const tampered = (change: (bytes: Uint8Array) => Uint8Array) =>
      errorCode(unframeCell(change(framed.slice()), binding, 32));
    expect(tampered((bytes) => bytes.fill(7, 40, 41))).toBe("SECURITY_TAMPER_DETECTED");
    expect(tampered((bytes) => bytes.subarray(0, bytes.length - 1))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    expect(tampered((bytes) => Uint8Array.from([...bytes, ...new Uint8Array(32)]))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
    expect(tampered((bytes) => bytes.fill(0, 32))).toBe("SECURITY_TAMPER_DETECTED");
    expect(tampered((bytes) => bytes.subarray(0, 40))).toBe("SECURITY_TAMPER_DETECTED");
    expect(errorCode(unframeCell(framed, new Uint8Array(32), 32))).toBe("SECURITY_TAMPER_DETECTED");
    expect(errorCode(unframeCell(framed, binding, 64))).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a validly sealed cell with malformed padding does not decode", async () => {
    const row = await chunkRow(chunkRecord(evidenceRecord().id));
    const ad = columnAssociatedData({
      table: "chunks",
      column: "page",
      rowId: String(row.id),
      schemaVersion: 1,
    });
    const framed = unwrap(await open(keys.chunks, row.page as Uint8Array<ArrayBuffer>, ad));
    const unpadded = Uint8Array.from([...framed.subarray(0, 32), ...new TextEncoder().encode("3")]);
    const resealed = unwrap(await seal(keys.chunks, unpadded, ad));
    expect(errorCode(await decodeRow(CHUNKS_TABLE, keys.chunks, { ...row, page: resealed }))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
  });
});

describe("the sealed length of a value does not give it away", () => {
  test("an absent optional field seals to the same length as a small present one", async () => {
    const evidence = evidenceRecord();
    const { page: _p, lineStart: _s, lineEnd: _e, ...absent } = chunkRecord(evidence.id);
    const present = { ...chunkRecord(evidence.id), cellRange: "AB12:XFD1048576" };
    const [without, withValues] = [await chunkRow(absent), await chunkRow(present)];
    for (const column of ["page", "line_start", "line_end", "cell_range"]) {
      expect(sizeOf(without, column)).toBe(sizeOf(withValues, column));
    }
  });

  test("every integer field seals to one length, from 0 to the largest safe integer", async () => {
    const fileId = evidenceRecord().id;
    const sizes = new Set<number>();
    for (const n of [1, 9, 12_345, 2 ** 31, Number.MAX_SAFE_INTEGER]) {
      const row = await chunkRow({ ...chunkRecord(fileId), page: n, lineStart: n, lineEnd: n });
      for (const column of ["page", "line_start", "line_end"]) sizes.add(sizeOf(row, column));
      sizes.add(sizeOf(await chunkRow({ ...chunkRecord(fileId), tokens: n - 1 }), "tokens"));
      sizes.add(sizeOf(await evidenceRow({ ...evidenceRecord(), sizeBytes: n }), "size_bytes"));
    }
    expect(sizes.size).toBe(1);
  });

  test("every media type, those the parsers use and the longest valid one, seals to one length", async () => {
    const longest = `${"a".repeat(63)}/${"b".repeat(127)}`;
    const types = [...PARSER_MEDIA_TYPES, longest].map((type) => MediaType.parse(type));
    const sizes = new Set<number>();
    for (const mediaType of types) {
      sizes.add(sizeOf(await evidenceRow({ ...evidenceRecord(), mediaType }), "media_type"));
    }
    expect(sizes.size).toBe(1);
  });

  test("short names and paths seal to one length; longer ones show only a size class", async () => {
    const nameSize = async (name: string) =>
      sizeOf(
        unwrap(await encodeRow(ENGAGEMENT_TABLE, keys.engagement, { ...engagementRecord(), name })),
        "name",
      );
    const short = new Set(await Promise.all(["A", "Acme", "x".repeat(30)].map(nameSize)));
    expect(short.size).toBe(1);
    const pathSize = async (path: string) =>
      sizeOf(await evidenceRow(evidenceRecord(path)), "original_path");
    expect(await pathSize("a.pdf")).toBe(await pathSize("policies/patch.pdf"));
    expect(await pathSize("x".repeat(70))).toBe(await pathSize("x".repeat(120)));
  });
});
