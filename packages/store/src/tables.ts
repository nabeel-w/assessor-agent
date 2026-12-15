import { Chunk, Engagement, EvidenceFile } from "@aa/core";
import { defineTable } from "#src/codec.ts";

/** The tables of schema version 1 (migrations.ts), each storing one core record schema. */
export const ENGAGEMENT_TABLE = defineTable("engagement", 1, Engagement);
export const EVIDENCE_FILES_TABLE = defineTable("evidence_files", 1, EvidenceFile);
export const CHUNKS_TABLE = defineTable("chunks", 1, Chunk);

export const TABLES = [ENGAGEMENT_TABLE, EVIDENCE_FILES_TABLE, CHUNKS_TABLE] as const;
