import type { Chunk, ChunkId, EvidenceFileId, EvidenceKind, Result } from "@aa/core";
import { ok } from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore } from "@aa/store";

/**
 * What the guards read to check a proposal: the cited chunks, the chunk stored before each in the
 * same file (a planted instruction can run across the boundary, #140), and what kind of evidence
 * each chunk's file is (the evidence register's kind, FR-40), for the evidence-quality caps (FR-23).
 */
export interface GuardEvidence {
  /** The chunk with this id, its text decrypted; null when there is none. */
  chunk(id: ChunkId): Promise<Result<Chunk | null>>;
  /** The chunk of the same file stored just before `chunk`, decrypted; null for the first. */
  before(chunk: Chunk): Promise<Result<Chunk | null>>;
  /** The file's kind of evidence, or undefined when the register does not know it (not capped). */
  kindOf(fileId: EvidenceFileId): EvidenceKind | undefined;
}

/**
 * The guards' evidence in one unlocked engagement: chunks from its store, kinds as the evidence
 * register gives them. `kinds` is required, so a caller cannot leave the FR-23 caps off by
 * forgetting it; a file the register gives no kind is not capped (decision 0008).
 */
export function storeEvidence(
  store: EngagementStore,
  kinds: ReadonlyMap<EvidenceFileId, EvidenceKind>,
): GuardEvidence {
  let previous: Map<string, ChunkId> | null = null;
  /** Each chunk's id to the id of the chunk before it in its file, read once from clear columns. */
  async function previousIds(): Promise<Result<Map<string, ChunkId>>> {
    if (previous !== null) return ok(previous);
    const rows = await store.listFields(CHUNKS_TABLE, ["id", "fileId"]);
    if (!rows.ok) return rows;
    const last = new Map<string, ChunkId>();
    const map = new Map<string, ChunkId>();
    for (const { id, fileId } of rows.value) {
      const before = last.get(fileId);
      if (before !== undefined) map.set(id, before);
      last.set(fileId, id);
    }
    previous = map;
    return ok(map);
  }
  return {
    chunk: (id) => store.get(CHUNKS_TABLE, id),
    async before(chunk) {
      const ids = await previousIds();
      if (!ids.ok) return ids;
      const id = ids.value.get(chunk.id);
      return id === undefined ? ok(null) : store.get(CHUNKS_TABLE, id);
    },
    kindOf: (fileId) => kinds.get(fileId),
  };
}
