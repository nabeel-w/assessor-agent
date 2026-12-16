import type { Database } from "bun:sqlite";
import { aaError, err, ok, type Result } from "@aa/core";
import { pragma } from "#src/database.ts";
import { ioError } from "#src/io-error.ts";

/**
 * One schema change. `version` counts from 1 with no gaps; `up` moves the database from
 * `version - 1` to `version` and `down` moves it back.
 */
export interface Migration {
  readonly version: number;
  readonly up: readonly string[];
  readonly down: readonly string[];
}

const NEWER = aaError(
  "USER_CONFLICT",
  "The engagement database was written by a newer version of aa; upgrade aa to open it",
);
const migrateFailed = ioError("Migrating the engagement database failed");
const BAD_TARGET = aaError("USER_INVALID_ARGUMENT", "There is no such database schema version");

/** The schema version, kept in the database header (`PRAGMA user_version`). */
export const schemaVersion = (db: Database): number => Number(pragma(db, "user_version"));

/** USER_CONFLICT for a database written by a newer `aa` than `migrations` know. */
export function refuseNewer(db: Database, migrations: readonly Migration[]): Result<void> {
  return schemaVersion(db) > migrations.length ? err(NEWER) : ok(undefined);
}

function checkSequence(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1)
      throw new TypeError("Migrations must be numbered 1, 2, 3…");
  });
}

/** Runs one migration's statements and records the new version, in one transaction. */
function step(db: Database, statements: readonly string[], version: number): void {
  db.transaction(() => {
    for (const statement of statements) db.exec(statement);
    db.exec(`PRAGMA user_version = ${version}`);
  })();
}

/**
 * Migrates the database up or down to `target` (by default the newest), one transaction per step,
 * so a failed step leaves the database at the version before it. Returns the version reached.
 * A database newer than every migration here is refused, never downgraded.
 */
export function migrate(
  db: Database,
  migrations: readonly Migration[],
  target = migrations.length,
): Result<number> {
  checkSequence(migrations);
  if (!Number.isSafeInteger(target) || target < 0 || target > migrations.length) {
    return err(BAD_TARGET);
  }
  const known = refuseNewer(db, migrations);
  if (!known.ok) return known;
  let version = schemaVersion(db);
  try {
    for (; version < target; version++) step(db, migrations[version]?.up ?? [], version + 1);
    for (; version > target; version--) step(db, migrations[version - 1]?.down ?? [], version - 1);
    return ok(version);
  } catch (cause) {
    return err(migrateFailed(cause));
  }
}
