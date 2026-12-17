import { describe, expect, test } from "bun:test";
import {
  AuditEvent,
  ChunkId,
  EngagementId,
  EvidenceFileId,
  SearchHit,
  SearchReport,
  TextSpan,
  VectorIndexHeader,
} from "#src/index.ts";

const hit: SearchHit = {
  chunkId: ChunkId.generate(),
  fileId: EvidenceFileId.generate(),
  path: "evidence/policies/mfa.txt",
  page: 2,
  lineStart: 3,
  lineEnd: 4,
  score: 1.5,
  spans: [{ start: 0, end: 3 }],
  excerpt: "MFA is enforced",
};

describe("search schemas", () => {
  test("a span is a non-empty range of offsets", () => {
    expect(TextSpan.safeParse({ start: 2, end: 5 }).success).toBe(true);
    for (const bad of [
      { start: 5, end: 5 },
      { start: 5, end: 2 },
      { start: -1, end: 2 },
    ]) {
      expect(TextSpan.safeParse(bad).success).toBe(false);
    }
  });

  test("a report holds hits with where each came from, and at most 100 of them", () => {
    const report: SearchReport = {
      engagementId: EngagementId.generate(),
      mode: "keyword",
      keywordOnly: "requested",
      backend: "postings",
      match: "any",
      indexed: 3,
      embedded: 0,
      hits: [hit],
    };
    expect(SearchReport.parse(report)).toEqual(report);
    expect(SearchHit.safeParse({ ...hit, extra: 1 }).success).toBe(false);
    expect(SearchReport.safeParse({ ...report, hits: Array(101).fill(hit) }).success).toBe(false);
  });

  test("a keyword-only report says why, and a hybrid one does not", () => {
    const base = {
      engagementId: EngagementId.generate(),
      backend: "fts5",
      match: "all",
      indexed: 0,
      embedded: 2,
      hits: [hit],
    };
    expect(SearchReport.safeParse({ ...base, mode: "hybrid" }).success).toBe(true);
    expect(SearchReport.safeParse({ ...base, mode: "keyword" }).success).toBe(false);
    const unavailable = { ...base, mode: "keyword", keywordOnly: "model_unavailable" };
    expect(SearchReport.safeParse(unavailable).success).toBe(true);
    const both = { ...base, mode: "hybrid", keywordOnly: "requested" };
    expect(SearchReport.safeParse(both).success).toBe(false);
  });

  test("a vector index header names the model, its size and int8", () => {
    const header = { model: "qwen3-embedding", serverModel: null, dimensions: 512 };
    expect(VectorIndexHeader.safeParse({ ...header, quantisation: "int8" }).success).toBe(true);
    expect(VectorIndexHeader.safeParse({ ...header, quantisation: "float" }).success).toBe(false);
    const odd = { ...header, dimensions: 500, quantisation: "int8" };
    expect(VectorIndexHeader.safeParse(odd).success).toBe(false);
  });

  test("the audit log records that a search ran by counts only, never its query", () => {
    const payload = { mode: "keyword", backend: "fts5", match: "all", indexed: 0, hits: 2 };
    expect(AuditEvent.safeParse({ action: "search.ran", payload }).success).toBe(true);
    const hybrid = { ...payload, mode: "hybrid", embedded: 4 };
    expect(AuditEvent.safeParse({ action: "search.ran", payload: hybrid }).success).toBe(true);
    const withQuery = { ...payload, query: "firewall" };
    expect(AuditEvent.safeParse({ action: "search.ran", payload: withQuery }).success).toBe(false);
  });
});
