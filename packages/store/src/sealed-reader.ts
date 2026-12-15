import { ok, type RecordSchema, type Result } from "@aa/core";
import type { SealedRow, TableCodec } from "#src/codec.ts";
import { openDatabaseReadOnly } from "#src/database.ts";
import { type EngagementPaths, engagementPaths } from "#src/layout.ts";
import { refuseNewer } from "#src/migrate.ts";
import { MIGRATIONS } from "#src/migrations.ts";
import { selectSealedRows } from "#src/rows.ts";
import { readSealFile } from "#src/seal-file.ts";

/**
 * A keyless, read-only view of an engagement for offline verification (`aa audit verify`, BUILD-
 * SPEC P8): it needs no unlock and reads only what is stored, so nothing in it is decrypted.
 */
export interface SealedReader {
  readonly paths: EngagementPaths;
  /** Rows as stored, unauthenticated, ordered by a clear column (rows.ts). */
  sealedRows<S extends RecordSchema>(table: TableCodec<S>, orderBy: string): Result<SealedRow[]>;
  /** The text of `audit/seal.json`, or null when there is none. */
  readSeal(): Promise<Result<string | null>>;
  close(): void;
}

/**
 * Opens the engagement `engagementId` under `dataRoot` read-only. A missing engagement is
 * USER_NOT_FOUND and a database from a newer `aa` USER_CONFLICT; nothing is created or migrated.
 */
export function openSealedReader(dataRoot: string, engagementId: string): Result<SealedReader> {
  const paths = engagementPaths(dataRoot, engagementId);
  if (!paths.ok) return paths;
  const db = openDatabaseReadOnly(paths.value.database);
  if (!db.ok) return db;
  const known = refuseNewer(db.value, MIGRATIONS);
  if (!known.ok) {
    db.value.close();
    return known;
  }
  return ok({
    paths: paths.value,
    sealedRows: (table, orderBy) => selectSealedRows(db.value, table, orderBy),
    readSeal: () => readSealFile(paths.value.seal),
    close: () => db.value.close(),
  });
}
