import type { Chunk, ChunkId, EvidenceFileId, EvidenceKind, Result } from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore } from "@aa/store";

/**
 * What the guards read to check a proposal: the cited chunks, and what kind of evidence each
 * chunk's file is (the evidence register's kind, FR-40), for the evidence-quality caps (FR-23).
 */
export interface GuardEvidence {
  /** The chunk with this id, its text decrypted; null when there is none. */
  chunk(id: ChunkId): Promise<Result<Chunk | null>>;
  /** The file's kind of evidence, or undefined when the register does not know it (not capped). */
  kindOf(fileId: EvidenceFileId): EvidenceKind | undefined;
}

/** The guards' evidence in one unlocked engagement: chunks from its store, kinds as given. */
export const storeEvidence = (
  store: EngagementStore,
  kinds: ReadonlyMap<EvidenceFileId, EvidenceKind> = new Map(),
): GuardEvidence => ({
  chunk: (id) => store.get(CHUNKS_TABLE, id),
  kindOf: (fileId) => kinds.get(fileId),
});
