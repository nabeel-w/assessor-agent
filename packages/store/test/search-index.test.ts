import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import type { Chunk, ChunkId, EvidenceFile, SearchBackend } from "@aa/core";
import type { BlindedToken, EngagementSession } from "@aa/crypto";
import {
  CHUNKS_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  type IndexQuery,
  openStore,
  tableRecord,
} from "#src/index.ts";
import { fts5Available } from "#src/search-backend.ts";
import { chunkRecord, evidenceRecord } from "./support/records.ts";
import { errorCode, newSession, tempDataRoot, unwrap } from "./support/session.ts";

/** A synthetic blinded token: 13 base32 characters, as `blindToken` makes. */
const token = (n: number) =>
  `t${[...String(n)].map((digit) => "abcdefghij"[Number(digit)]).join("")}`.padEnd(13, "x");
const T = Array.from({ length: 24 }, (_, n) => token(n) as BlindedToken);
const at = (n: number) => T[n] as BlindedToken;

/** A fixed pseudo-random sequence, so the corpus is the same on every run. */
function lcg(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}

/** 80 chunks of 3 to 40 tokens, drawn with a skew so some tokens are common and some rare. */
function corpus(): BlindedToken[][] {
  const next = lcg(42);
  return Array.from({ length: 80 }, () =>
    Array.from({ length: 3 + Math.floor(next() * 38) }, () => at(Math.floor(next() ** 2 * 24))),
  );
}

interface Indexed {
  readonly store: EngagementStore;
  readonly files: EvidenceFile[];
  readonly chunks: Chunk[];
}

/** Stores two files' chunks and indexes `bags`, chunk i with bag i. */
async function indexedStore(
  store: EngagementStore,
  bags: readonly BlindedToken[][],
): Promise<Indexed> {
  const files = [evidenceRecord("a.txt"), evidenceRecord("b.txt")];
  const chunks = bags.map((_, i) => chunkRecord((files[i % 2] as EvidenceFile).id, `chunk ${i}`));
  unwrap(
    await store.insertAll([
      ...files.map((file) => tableRecord(EVIDENCE_FILES_TABLE, file)),
      ...chunks.map((chunk) => tableRecord(CHUNKS_TABLE, chunk)),
    ]),
  );
  const pending = unwrap(store.searchIndex.unindexedChunks(null, 1000));
  expect(pending).toEqual(chunks.map((chunk) => chunk.id));
  unwrap(
    store.searchIndex.add(chunks.map((chunk, i) => ({ chunkId: chunk.id, tokens: bags[i] ?? [] }))),
  );
  return { store, files, chunks };
}

async function open(session: EngagementSession, root: string, backend?: SearchBackend) {
  return unwrap(await openStore(root, session, { searchBackend: backend }));
}

const QUERIES: readonly Omit<IndexQuery, "limit">[] = [
  { tokens: [at(0)], match: "all" },
  { tokens: [at(20)], match: "all" },
  { tokens: [at(1), at(5)], match: "all" },
  { tokens: [at(1), at(5), at(17)], match: "any" },
  { tokens: [at(23), at(0)], match: "any" },
];

describe("the keyword index's startup check", () => {
  test("uses FTS5 when SQLite has it, which Bun's SQLite does", async () => {
    expect(fts5Available(new Database(":memory:"))).toBe(true);
    const store = await open(await newSession(), await tempDataRoot());
    expect(store.searchIndex.backend).toBe("fts5");
    unwrap(await store.close());
  });

  test("falls back to the postings tables, emptying an index built with the other backend", async () => {
    const session = await newSession();
    const root = await tempDataRoot();
    const { store, chunks } = await indexedStore(await open(session, root), corpus());
    expect(unwrap(store.searchIndex.unindexedChunks(null, 1000))).toEqual([]);
    unwrap(await store.close());
    const first = await open(session, root, "postings");
    expect(first.searchIndex.backend).toBe("postings");
    expect(unwrap(first.searchIndex.unindexedChunks(null, 1000))).toEqual(chunks.map((c) => c.id));
    unwrap(await first.close());
  });
});

describe("the two backends", () => {
  test("rank and score every query the same way, with FTS5's bm25", async () => {
    const session = await newSession();
    const root = await tempDataRoot();
    const bags = corpus();
    const fts = await indexedStore(await open(session, root, "fts5"), bags);
    const ftsResults = QUERIES.map((query) =>
      unwrap(fts.store.searchIndex.query({ ...query, limit: 50 })),
    );
    unwrap(await fts.store.close());
    const postings = await open(session, root, "postings");
    unwrap(
      postings.searchIndex.add(
        fts.chunks.map((chunk, i) => ({ chunkId: chunk.id, tokens: bags[i] ?? [] })),
      ),
    );
    QUERIES.forEach((query, i) => {
      const expected = ftsResults[i] ?? [];
      const got = unwrap(postings.searchIndex.query({ ...query, limit: 50 }));
      expect(expected.length).toBeGreaterThan(0);
      expect(got.map((hit) => hit.chunkId)).toEqual(expected.map((hit) => hit.chunkId));
      for (const [n, hit] of got.entries()) {
        expect(hit.score).toBeCloseTo(expected[n]?.score ?? Number.NaN, 9);
      }
    });
    unwrap(await postings.close());
  });

  for (const backend of ["fts5", "postings"] as const) {
    describe(backend, () => {
      test("needs every token with `all`, any with `any`, and ranks rarer and denser matches higher", async () => {
        const store = await open(await newSession(), await tempDataRoot(), backend);
        const bags = [[at(0), at(1)], [at(0)], [at(1), at(1), at(2)], [at(2), at(3)], [at(3)]];
        const { chunks } = await indexedStore(store, bags);
        const ids = (query: IndexQuery) =>
          unwrap(store.searchIndex.query(query)).map((hit) =>
            chunks.findIndex((c) => c.id === hit.chunkId),
          );
        expect(ids({ tokens: [at(0), at(1)], match: "all", limit: 10 })).toEqual([0]);
        expect(ids({ tokens: [at(0), at(1)], match: "any", limit: 10 }).sort()).toEqual([0, 1, 2]);
        expect(ids({ tokens: [at(1)], match: "all", limit: 10 })).toEqual([2, 0]);
        expect(ids({ tokens: [at(9)], match: "any", limit: 10 })).toEqual([]);
        expect(ids({ tokens: [at(0), at(9)], match: "all", limit: 10 })).toEqual([]);
        expect(ids({ tokens: [at(3)], match: "all", limit: 1 })).toHaveLength(1);
        expect(ids({ tokens: [at(3)], match: "all", limit: 1, offset: 1 })).toHaveLength(1);
        expect(ids({ tokens: [at(3)], match: "all", limit: 1, offset: 2 })).toEqual([]);
        unwrap(await store.close());
      });

      test("keeps the chunks of the files asked for", async () => {
        const store = await open(await newSession(), await tempDataRoot(), backend);
        const { files, chunks } = await indexedStore(store, [[at(0)], [at(0)], [at(0)]]);
        const hits = unwrap(
          store.searchIndex.query({
            tokens: [at(0)],
            match: "all",
            limit: 10,
            fileIds: [(files[1] as EvidenceFile).id],
          }),
        );
        expect(hits.map((hit) => hit.chunkId)).toEqual([(chunks[1] as Chunk).id]);
        unwrap(await store.close());
      });

      test("drops a chunk's entry when the chunk goes with its file", async () => {
        const store = await open(await newSession(), await tempDataRoot(), backend);
        const { files } = await indexedStore(store, [[at(4)], [at(4)]]);
        expect(
          unwrap(store.searchIndex.query({ tokens: [at(4)], match: "all", limit: 10 })),
        ).toHaveLength(2);
        expect(unwrap(store.remove(EVIDENCE_FILES_TABLE, (files[0] as EvidenceFile).id))).toBe(
          true,
        );
        expect(
          unwrap(store.searchIndex.query({ tokens: [at(4)], match: "all", limit: 10 })),
        ).toHaveLength(1);
        unwrap(await store.close());
      });
    });
  }
});

describe("the keyword index", () => {
  test("stores each chunk as a bag of blinded tokens, sorted, with its length", async () => {
    const root = await tempDataRoot();
    const session = await newSession();
    const store = await open(session, root, "postings");
    const { chunks } = await indexedStore(store, [[at(3), at(1), at(3), at(2)]]);
    unwrap(await store.close());
    const db = new Database(`${store.paths.database}`, { readonly: true });
    expect(db.query("SELECT chunk_id, length FROM search_docs").all()).toEqual([
      { chunk_id: (chunks[0] as Chunk).id, length: 4 },
    ]);
    expect(db.query("SELECT token, tf FROM search_postings ORDER BY token").all()).toEqual([
      { token: at(1), tf: 1 },
      { token: at(2), tf: 1 },
      { token: at(3), tf: 2 },
    ]);
    db.close();
  });

  test("refuses queries that are not distinct blinded tokens, and limits out of range", async () => {
    const store = await open(await newSession(), await tempDataRoot());
    const base: IndexQuery = { tokens: [at(0)], match: "all", limit: 10 };
    for (const bad of [
      { ...base, tokens: [] },
      { ...base, tokens: [at(0), at(0)] },
      { ...base, tokens: ["policy" as BlindedToken] },
      { ...base, tokens: ['"a" OR "b"' as BlindedToken] },
      { ...base, tokens: T.concat(T, T).map((_, n) => token(n + 100) as BlindedToken) },
      { ...base, limit: 0 },
      { ...base, limit: 1001 },
      { ...base, offset: -1 },
    ]) {
      expect(errorCode(store.searchIndex.query(bad))).toBe("USER_INVALID_ARGUMENT");
    }
    expect(
      errorCode(
        store.searchIndex.add([
          { chunkId: "x" as ChunkId, tokens: ["plain words" as BlindedToken] },
        ]),
      ),
    ).toBe("INTERNAL_UNEXPECTED");
    unwrap(await store.close());
  });

  test("refuses every call once the session locks", async () => {
    const session = await newSession();
    const store = await open(session, await tempDataRoot());
    session.lock();
    expect(errorCode(store.searchIndex.unindexedChunks(null, 10))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(store.searchIndex.add([]))).toBe("USER_ENGAGEMENT_LOCKED");
    expect(errorCode(store.searchIndex.query({ tokens: [at(0)], match: "all", limit: 1 }))).toBe(
      "USER_ENGAGEMENT_LOCKED",
    );
    await store.close();
  });
});
