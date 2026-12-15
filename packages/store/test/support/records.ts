import {
  BlobId,
  type Chunk,
  ChunkId,
  type Engagement,
  EngagementId,
  type EvidenceFile,
  EvidenceFileId,
} from "@aa/core";

/** Synthetic records only (guardrail 6). `text` lets a test plant a canary in every free-text field. */
export const engagementRecord = (text = "Synthetic Pty Ltd"): Engagement => ({
  id: EngagementId.generate(),
  name: text,
  classification: "P",
  ismVersion: "2026.12",
  createdAt: "2026-12-15T01:02:03.456Z",
});

export const evidenceRecord = (text = "policies/patching.docx"): EvidenceFile => ({
  id: EvidenceFileId.generate(),
  blobId: BlobId.generate(),
  sha256: "a".repeat(64),
  originalPath: text,
  mediaType: "application/pdf",
  sizeBytes: 123_456,
  ingestedAt: "2026-12-15T01:02:03.456Z",
  parseStatus: "parsed",
});

export const chunkRecord = (
  fileId: EvidenceFile["id"],
  text = "Patches are applied weekly.",
): Chunk => ({
  id: ChunkId.generate(),
  fileId,
  text,
  page: 3,
  lineStart: 10,
  lineEnd: 12,
  tokens: 6,
});
