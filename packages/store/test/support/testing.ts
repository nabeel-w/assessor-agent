import { Database } from "bun:sqlite";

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
