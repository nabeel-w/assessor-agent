import {
  type AuditEntry,
  AuditEntryId,
  BlobId,
  type Chunk,
  ChunkId,
  type Engagement,
  EngagementId,
  type EvidenceFile,
  EvidenceFileId,
} from "@aa/core";

/**
 * Synthetic records only (guardrail 6). `text` lets a test plant a canary in every free-text field.
 * A store takes only its own engagement's row, so pass the session's id for a row to insert.
 */
export const engagementRecord = (
  text = "Synthetic Pty Ltd",
  id: Engagement["id"] = EngagementId.generate(),
): Engagement => ({
  id,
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
  label: "P",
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

/** The first audit entry of an engagement, whose payload carries `text` as the engagement name. */
export const auditRecord = (text = "Synthetic Pty Ltd"): AuditEntry => ({
  id: AuditEntryId.generate(),
  seq: 0,
  prevHash: "0".repeat(64),
  at: "2026-12-15T01:02:03.456Z",
  actor: "assessor",
  action: "engagement.created",
  payload: {
    name: text,
    classification: "P",
    ismVersion: "2026.12",
    endpoint: "http://127.0.0.1:8080/v1",
    insecureLan: false,
  },
});
