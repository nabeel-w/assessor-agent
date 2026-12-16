import { Database } from "bun:sqlite";
import { ChunkId, type EvidenceFileId } from "@aa/core";

/**
 * `@aa/store/testing`: test support for packages that build on the store (test code only; the
 * dependency check refuses it in product code). SQL stays in this package, so a test elsewhere
 * that edits a database the way an attacker with file access would goes through `rawSql`.
 */
export { type CanaryHit, canaryForms, scanForCanaries } from "./canary.ts";
export { chunkRecord, engagementRecord, evidenceRecord } from "./records.ts";
export { errorCode, newSession, tempDataRoot, unwrap } from "./session.ts";

/** One statement and its named parameters (`$name`). */
export type RawStatement = readonly [sql: string, params?: Record<string, string | number>];

/** Runs statements on a closed engagement database file directly, with no codec and no key. */
export function rawSql(databasePath: string, ...statements: readonly RawStatement[]): void {
  const db = new Database(databasePath);
  try {
    for (const [sql, params] of statements) db.query(sql).run(params ?? {});
  } finally {
    db.close();
  }
}

/**
 * Adds `count` chunk rows of file `fileId` (which must exist) to an open engagement database,
 * through a second connection, with every sealed column empty: ids for a test that needs many
 * chunks and never reads one (the vector index's size test). Returns their ids, in id order.
 */
export function insertBareChunks(
  databasePath: string,
  fileId: EvidenceFileId,
  count: number,
): ChunkId[] {
  const ids = Array.from({ length: count }, () => ChunkId.generate()).sort();
  const db = new Database(databasePath);
  try {
    const insert = db.query(
      `INSERT INTO chunks (id, file_id, entry_path, text, page, line_start, line_end, cell_range, tokens)
        VALUES ($id, $file, x'', x'', x'', x'', x'', x'', x'')`,
    );
    db.transaction(() => {
      for (const id of ids) insert.run({ id, file: fileId });
    })();
  } finally {
    db.close();
  }
  return ids;
}
