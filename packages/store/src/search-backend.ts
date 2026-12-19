import type { Database } from "bun:sqlite";
import { aaError, err, ok, type Result, type SearchBackend } from "@aa/core";
import { run } from "#src/rows.ts";

/**
 * Which keyword index an engagement database uses (P3-T1: "startup check for FTS5 with
 * postings-table fallback"). Migration 5 makes the tables both share (`search_meta`,
 * `search_docs`) and the postings table; the FTS5 table and its trigger are made here, at open,
 * only when this SQLite has FTS5, since a migration cannot depend on how SQLite was built.
 */

/** The FTS5 table: one row per indexed chunk (`rowid` is `search_docs.doc`), contentless. */
export const FTS_TABLE = "search_fts";
const FTS_TRIGGER = "search_docs_unindex";

/**
 * Contentless (no copy of the inserted text is kept), with deletes, so a chunk's row can go
 * when its chunk does. The `ascii` tokeniser splits on anything but letters and digits; blinded
 * tokens are base32, so each is one FTS5 token. The default `detail=full` stays: tokens go in as
 * a sorted bag, so its positions say nothing beyond the bag, and `detail=column` would drop the
 * term counts bm25 ranks by (checked for #127: every score came out 0; decision 0008).
 */
const FTS_OBJECTS = [
  `CREATE VIRTUAL TABLE ${FTS_TABLE} USING fts5(tokens, content='', contentless_delete=1, tokenize='ascii')`,
  `CREATE TRIGGER ${FTS_TRIGGER} AFTER DELETE ON search_docs
    BEGIN DELETE FROM ${FTS_TABLE} WHERE rowid = old.doc; END`,
];

const NO_FTS5 = aaError(
  "INTERNAL_UNEXPECTED",
  "The FTS5 search index was asked for, but this SQLite has no FTS5",
);

/**
 * Whether this SQLite can hold the FTS5 index: a contentless table with deletes (SQLite 3.43 or
 * later, built with FTS5). Probed in the in-memory temp schema (`temp_store=MEMORY`), so nothing
 * reaches the disk.
 */
export function fts5Available(db: Database): boolean {
  try {
    db.exec(
      "CREATE VIRTUAL TABLE temp.aa_fts5_probe USING fts5(t, content='', contentless_delete=1)",
    );
    db.exec("DROP TABLE temp.aa_fts5_probe");
    return true;
  } catch {
    return false;
  }
}

const recordedBackend = (db: Database): string | null => {
  const row = db.query("SELECT value FROM search_meta WHERE key = 'backend'").get() as {
    value: string;
  } | null;
  return row?.value ?? null;
};

/**
 * Empties the index and sets it up for `wanted`, in one transaction. The old FTS5 table is
 * dropped only when this SQLite has FTS5: without it SQLite cannot drop one, so it is left, as
 * blinded tokens only, until an `aa` with FTS5 opens the engagement.
 */
function switchBackend(db: Database, wanted: SearchBackend, hasFts5: boolean): void {
  db.transaction(() => {
    db.exec(`DROP TRIGGER IF EXISTS ${FTS_TRIGGER}`);
    if (hasFts5) db.exec(`DROP TABLE IF EXISTS ${FTS_TABLE}`);
    db.exec("DELETE FROM search_docs");
    if (wanted === "fts5") for (const statement of FTS_OBJECTS) db.exec(statement);
    db.query("INSERT OR REPLACE INTO search_meta (key, value) VALUES ('backend', $value)").run({
      value: wanted,
    });
  })();
}

/**
 * The startup check: the index uses FTS5 when this SQLite has it, else the postings tables
 * (`forced` picks one, for tests). When the index was built with another (a new engagement, or
 * one moved between machines), or names none it knows, it is emptied and set up for this one; the next `aa search`
 * indexes every chunk again from the encrypted text (`@aa/search` `syncSearchIndex`).
 */
export function prepareSearchIndex(db: Database, forced?: SearchBackend): Result<SearchBackend> {
  const hasFts5 = fts5Available(db);
  const wanted = forced ?? (hasFts5 ? "fts5" : "postings");
  if (wanted === "fts5" && !hasFts5) return err(NO_FTS5);
  const recorded = run(() => recordedBackend(db));
  if (!recorded.ok) return recorded;
  if (recorded.value === wanted) return ok(wanted);
  const switched = run(() => switchBackend(db, wanted, hasFts5));
  return switched.ok ? ok(wanted) : switched;
}
