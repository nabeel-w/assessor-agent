import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  BlobId,
  Chunk,
  ChunkId,
  Engagement,
  EngagementId,
  EvidenceFile,
  EvidenceFileId,
  isStoredInClear,
  plaintextAtRest,
} from "#src/index.ts";

const inClear = (schema: z.ZodObject) =>
  Object.entries(schema.shape)
    .filter(([, field]) => isStoredInClear(field))
    .map(([name]) => name);

describe("plaintextAtRest", () => {
  test("marks a copy and leaves the original schema unmarked", () => {
    const original = z.string();
    const marked = plaintextAtRest(original);
    expect(isStoredInClear(marked)).toBe(true);
    expect(isStoredInClear(original)).toBe(false);
    expect(isStoredInClear(EngagementId)).toBe(false);
    expect(marked.parse("kept")).toBe("kept");
  });

  test("an unmarked field, or one wrapped after marking, is not in clear", () => {
    expect(isStoredInClear(plaintextAtRest(z.string()).optional())).toBe(false);
    expect(isStoredInClear(z.string())).toBe(false);
  });
});

describe("stored records (BUILD-SPEC Appendix A)", () => {
  test("only ids, our timestamps, our states and listed engagement metadata are in clear", () => {
    expect(inClear(Engagement)).toEqual(["id", "classification", "ismVersion", "createdAt"]);
    expect(inClear(EvidenceFile)).toEqual(["id", "blobId", "ingestedAt", "parseStatus"]);
    expect(inClear(Chunk)).toEqual(["id", "fileId"]);
  });

  test("an evidence file needs a lowercase SHA-256 digest and a UTC instant", () => {
    const file = {
      id: EvidenceFileId.generate(),
      blobId: BlobId.generate(),
      sha256: "0".repeat(64),
      originalPath: "a.txt",
      mediaType: "text/plain",
      sizeBytes: 1,
      ingestedAt: "2026-12-15T00:00:00.123456789Z",
      parseStatus: "pending",
    };
    expect(EvidenceFile.safeParse(file).success).toBe(true);
    expect(EvidenceFile.safeParse({ ...file, sha256: "A".repeat(64) }).success).toBe(false);
    expect(EvidenceFile.safeParse({ ...file, ingestedAt: "2026-12-15" }).success).toBe(false);
  });

  test("a chunk keeps the segment rule that lines run forwards", () => {
    const chunk = {
      id: ChunkId.generate(),
      fileId: EvidenceFileId.generate(),
      text: "t",
      tokens: 1,
    };
    expect(Chunk.safeParse({ ...chunk, lineStart: 2, lineEnd: 2 }).success).toBe(true);
    expect(Chunk.safeParse({ ...chunk, lineStart: 3, lineEnd: 2 }).success).toBe(false);
  });
});
