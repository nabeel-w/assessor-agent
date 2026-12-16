import type { Database } from "bun:sqlite";
import {
  aaError,
  ChunkId,
  type EvidenceFileId,
  err,
  ok,
  type Result,
  type SearchBackend,
  type SearchMatch,
} from "@aa/core";
import type { BlindedToken } from "@aa/crypto";
import { run } from "#src/rows.ts";
import { FTS_TABLE } from "#src/search-backend.ts";

/** One chunk's blinded tokens, as the tokeniser found them (repeats count; order is not kept). */
export interface IndexEntry {
  readonly chunkId: ChunkId;
  readonly tokens: readonly BlindedToken[];
}

/** A keyword query over blinded tokens; `fileIds`, when given, keeps chunks of those files only. */
export interface IndexQuery {
  /** Distinct blinded tokens: 1 to `MAX_QUERY_TOKENS`. */
  readonly tokens: readonly BlindedToken[];
  readonly match: SearchMatch;
  readonly limit: number;
  readonly offset?: number | undefined;
  readonly fileIds?: readonly EvidenceFileId[] | undefined;
}

/** A ranked chunk: its bm25 score, positive, higher is better. */
export interface IndexHit {
  readonly chunkId: ChunkId;
  readonly score: number;
}

/**
 * The engagement's keyword index (P3-T1): blinded tokens in, ranked chunk ids out. It never sees
 * a word of the text; `@aa/search` tokenises and blinds, and finds the matched spans in the
 * decrypted chunks. Both backends rank with FTS5's own bm25 (k1 = 1.2, b = 0.75), so they give
 * the same scores.
 */
export interface SearchIndexStore {
  readonly backend: SearchBackend;
  /** Up to `limit` ids of chunks not yet indexed, in id order, after `after` when given. */
  unindexedChunks(after: ChunkId | null, limit: number): Result<ChunkId[]>;
  /** Indexes each chunk's tokens, all in one transaction. */
  add(entries: readonly IndexEntry[]): Result<void>;
  /** Ranked chunks (score, then index order), at most `limit` from `offset`. */
  query(query: IndexQuery): Result<IndexHit[]>;
}

/** The most distinct tokens one query may have. */
export const MAX_QUERY_TOKENS = 64;
/** The most hits one query may ask for. */
export const MAX_QUERY_LIMIT = 1000;

const K1 = 1.2;
const B = 0.75;
/** FTS5's floor for the idf of a token in over half the chunks. */
const MIN_IDF = 1e-6;
const BLINDED = /^[a-z2-7]{13}$/;

const BAD_QUERY = aaError("USER_INVALID_ARGUMENT", "The search query is not valid");
const BAD_TOKEN = aaError("INTERNAL_UNEXPECTED", "Only blinded tokens can be indexed");

function checkQuery(query: IndexQuery): Result<void> {
  const { tokens, limit, offset = 0 } = query;
  const valid =
    tokens.length > 0 &&
    tokens.length <= MAX_QUERY_TOKENS &&
    new Set(tokens).size === tokens.length &&
    tokens.every((token) => BLINDED.test(token)) &&
    Number.isSafeInteger(limit) &&
    limit > 0 &&
    limit <= MAX_QUERY_LIMIT &&
    Number.isSafeInteger(offset) &&
    offset >= 0;
  return valid ? ok(undefined) : err(BAD_QUERY);
}

/** Keeps the chunks of `fileIds` only, when given: a join with `chunks` on its clear file id. */
const fileFilter = (query: IndexQuery) =>
  query.fileIds === undefined
    ? { join: "", params: {} }
    : {
        join: "JOIN chunks c ON c.id = d.chunk_id AND c.file_id IN (SELECT value FROM json_each($files))",
        params: { files: JSON.stringify(query.fileIds) },
      };

/**
 * Scores are ordered rounded to this many decimal places, then by index order, so two chunks
 * whose scores differ only by how the sum was rounded rank the same way on either backend.
 */
const SCORE_PLACES = 9;

const page = (query: IndexQuery) => ({
  limit: query.limit,
  offset: query.offset ?? 0,
  places: SCORE_PLACES,
});

const hits = (rows: { chunkId: string; score: number }[]): IndexHit[] =>
  rows.map((row) => ({ chunkId: ChunkId.parse(row.chunkId), score: row.score }));

/** FTS5: every token (`all`) or any, ranked by FTS5's bm25 (negated: FTS5's best is lowest). */
function queryFts(db: Database, query: IndexQuery): IndexHit[] {
  const filter = fileFilter(query);
  const match = query.tokens
    .map((token) => `"${token}"`)
    .join(query.match === "all" ? " " : " OR ");
  const sql = `SELECT d.chunk_id AS chunkId, -bm25(${FTS_TABLE}) AS score
    FROM ${FTS_TABLE} JOIN search_docs d ON d.doc = ${FTS_TABLE}.rowid ${filter.join}
    WHERE ${FTS_TABLE} MATCH $match
    ORDER BY round(score, $places) DESC, d.doc LIMIT $limit OFFSET $offset`;
  return hits(db.query(sql).all({ match, ...page(query), ...filter.params }) as never);
}

/** bm25's idf as FTS5 computes it, for a token in `df` of `n` chunks. */
const idf = (n: number, df: number) => Math.max(Math.log((n - df + 0.5) / (df + 0.5)), MIN_IDF);

/** The postings tables: the same bm25 as FTS5, summed in SQL with each token's idf as input. */
function queryPostings(db: Database, query: IndexQuery): IndexHit[] {
  const corpus = db
    .query("SELECT count(*) AS n, coalesce(sum(length), 0) AS total FROM search_docs")
    .get() as { n: number; total: number };
  const dfSql = `SELECT token, count(*) AS df FROM search_postings
    WHERE token IN (SELECT value FROM json_each($tokens)) GROUP BY token`;
  const found = db.query(dfSql).all({ tokens: JSON.stringify(query.tokens) }) as {
    token: string;
    df: number;
  }[];
  if (found.length === 0 || (query.match === "all" && found.length < query.tokens.length)) {
    return [];
  }
  const weights = found.map(({ token, df }) => [token, idf(corpus.n, df)]);
  const filter = fileFilter(query);
  const having = query.match === "all" ? "HAVING count(*) = $need" : "";
  const sql = `WITH q (token, idf) AS (
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each($weights))
    SELECT d.chunk_id AS chunkId,
      sum(q.idf * p.tf * ($k1 + 1) / (p.tf + $k1 * (1 - $b + $b * d.length / $avgdl))) AS score
    FROM q JOIN search_postings p ON p.token = q.token JOIN search_docs d ON d.doc = p.doc
    ${filter.join}
    GROUP BY d.doc ${having}
    ORDER BY round(score, $places) DESC, d.doc LIMIT $limit OFFSET $offset`;
  const params = {
    weights: JSON.stringify(weights),
    k1: K1,
    b: B,
    avgdl: corpus.total / corpus.n,
    ...(query.match === "all" ? { need: query.tokens.length } : {}),
    ...page(query),
    ...filter.params,
  };
  return hits(db.query(sql).all(params) as never);
}

/** How often each token appears, in token order, so the stored order says nothing of the text. */
function bagOf(tokens: readonly BlindedToken[]): [BlindedToken, number][] {
  const counts = new Map<BlindedToken, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function addEntries(db: Database, backend: SearchBackend, entries: readonly IndexEntry[]): void {
  const doc = db.query(
    "INSERT INTO search_docs (chunk_id, length) VALUES ($chunk, $length) RETURNING doc",
  );
  const write =
    backend === "fts5"
      ? db.query(`INSERT INTO ${FTS_TABLE} (rowid, tokens) VALUES ($doc, $text)`)
      : db.query("INSERT INTO search_postings (token, doc, tf) VALUES ($token, $doc, $tf)");
  db.transaction(() => {
    for (const { chunkId, tokens } of entries) {
      const row = doc.get({ chunk: chunkId, length: tokens.length }) as { doc: number };
      const bag = bagOf(tokens);
      if (backend === "fts5") {
        const text = bag.flatMap(([token, tf]) => Array<string>(tf).fill(token)).join(" ");
        write.run({ doc: row.doc, text });
      } else {
        for (const [token, tf] of bag) write.run({ token, doc: row.doc, tf });
      }
    }
  })();
}

/** The index of an open store; `usable` is the store's check that it is open and unlocked. */
export function searchIndexStore(
  db: Database,
  backend: SearchBackend,
  usable: () => Result<void>,
): SearchIndexStore {
  return {
    backend,
    unindexedChunks(after, limit) {
      const open = usable();
      if (!open.ok) return open;
      const sql = `SELECT c.id FROM chunks c LEFT JOIN search_docs d ON d.chunk_id = c.id
        WHERE d.doc IS NULL AND c.id > $after ORDER BY c.id LIMIT $limit`;
      return run(() =>
        db
          .query(sql)
          .values({ after: after ?? "", limit })
          .map(([id]) => ChunkId.parse(id)),
      );
    },
    add(entries) {
      const open = usable();
      if (!open.ok) return open;
      if (!entries.every((entry) => entry.tokens.every((token) => BLINDED.test(token)))) {
        return err(BAD_TOKEN);
      }
      return run(() => addEntries(db, backend, entries));
    },
    query(query) {
      const open = usable();
      if (!open.ok) return open;
      const checked = checkQuery(query);
      if (!checked.ok) return checked;
      return run(() => (backend === "fts5" ? queryFts(db, query) : queryPostings(db, query)));
    },
  };
}
