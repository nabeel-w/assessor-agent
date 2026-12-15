import { AuditEntry, Chunk, Engagement, EvidenceFile } from "@aa/core";
import { defineTable } from "#src/codec.ts";

/**
 * Every media type seals to one size: the longest `MediaType` allows is 191 characters, 193 bytes
 * of JSON, so a 256-byte class holds them all and the stored size tells nothing about the type.
 */
const MEDIA_TYPE_PAD_FLOOR = 256;

/** The tables of the schema (migrations.ts), each storing one core record schema. */
export const ENGAGEMENT_TABLE = defineTable("engagement", 1, Engagement);
export const EVIDENCE_FILES_TABLE = defineTable("evidence_files", 1, EvidenceFile, {
  padFloor: { mediaType: MEDIA_TYPE_PAD_FLOOR },
});
export const CHUNKS_TABLE = defineTable("chunks", 1, Chunk);

/** Schema version 2: the audit log, whose payload is the only encrypted column. */
export const AUDIT_TABLE = defineTable("audit_log", 1, AuditEntry);

export const TABLES = [ENGAGEMENT_TABLE, EVIDENCE_FILES_TABLE, CHUNKS_TABLE, AUDIT_TABLE] as const;
