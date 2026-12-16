import type { Chunk, Embedder, EmbedRequest, EvidenceFile } from "@aa/core";
import { ok } from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import {
  CHUNKS_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  openStore,
  tableRecord,
} from "@aa/store";
import { chunkRecord, evidenceRecord, newSession, tempDataRoot, unwrap } from "@aa/store/testing";

export const SERVER_MODEL = "synthetic-embed-q8";

/** FNV-1a, for spreading words over dimensions. */
function hash(word: string): number {
  let h = 0x811c9dc5;
  for (const char of word) h = Math.imul(h ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return h;
}

/**
 * A synthetic embedding of `text`: each word adds +1 or -1 to two dimensions chosen by its hash,
 * so texts that share words point the same way. Like an instruction-aware model, it reads a
 * query's instruction (everything up to `Query: `) as no words of the query.
 */
export function wordVector(text: string, length = 64): Float32Array {
  const vector = new Float32Array(length);
  const words = text.split("Query: ").at(-1) ?? "";
  for (const word of words.toLowerCase().match(/[a-z0-9-]+/g) ?? []) {
    const h = hash(word);
    for (const at of [h % length, (h >>> 12) % length]) {
      vector[at] = (vector[at] ?? 0) + (h & 1 ? 1 : -1);
    }
  }
  return vector;
}

/** An embedder of `wordVector`s. Records every request; no network. */
export function wordEmbedder(length = 64, serverModel: string | null = SERVER_MODEL) {
  const requests: EmbedRequest[] = [];
  const embedder: Embedder = {
    async embed(request) {
      requests.push(request);
      const vectors = request.texts.map((text) => wordVector(text, length));
      return ok({ vectors, serverModel, promptTokens: null });
    },
  };
  return { embedder, requests };
}

export interface Engagement {
  readonly session: EngagementSession;
  readonly store: EngagementStore;
  readonly file: EvidenceFile;
  readonly chunks: Chunk[];
  readonly root: string;
}

/** A store with one evidence file holding a chunk of each text. */
export async function engagement(texts: readonly string[]): Promise<Engagement> {
  const session = await newSession();
  const root = await tempDataRoot();
  const store = unwrap(await openStore(root, session));
  const file = evidenceRecord();
  const chunks = texts.map((text) => chunkRecord(file.id, text));
  unwrap(
    await store.insertAll([
      tableRecord(EVIDENCE_FILES_TABLE, file),
      ...chunks.map((chunk) => tableRecord(CHUNKS_TABLE, chunk)),
    ]),
  );
  return { session, store, file, chunks, root };
}
