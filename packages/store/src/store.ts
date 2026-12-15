import type { Database } from "bun:sqlite";
import { rm } from "node:fs/promises";
import {
  aaError,
  type BlobId,
  err,
  ok,
  type RecordOf,
  type RecordSchema,
  type Result,
} from "@aa/core";
import type { EngagementSession } from "@aa/crypto";
import { decodeRow, encodeRow, rowIdOf, type TableCodec } from "#src/codec.ts";
import { openDatabase } from "#src/database.ts";
import { type PlaintextSink, readEncryptedFile, writeEncryptedFile } from "#src/encrypted-file.ts";
import { ioError } from "#src/io-error.ts";
import { type StoreKeys, storeKeys } from "#src/keys.ts";
import { type EngagementPaths, engagementPaths, ensureFolders, evidencePath } from "#src/layout.ts";
import { migrate } from "#src/migrate.ts";
import { MIGRATIONS } from "#src/migrations.ts";
import { clearTempFolder, newTempFile, type TempFile } from "#src/temp-file.ts";

/** One unlocked engagement's folder and database; every sensitive byte goes through `@aa/crypto`. */
export interface EngagementStore {
  readonly paths: EngagementPaths;
  insert<S extends RecordSchema>(table: TableCodec<S>, record: RecordOf<S>): Promise<Result<void>>;
  /** The record with this id, or null when there is none. */
  get<S extends RecordSchema>(
    table: TableCodec<S>,
    id: string,
  ): Promise<Result<RecordOf<S> | null>>;
  /** True when a row was deleted. */
  remove<S extends RecordSchema>(table: TableCodec<S>, id: string): Result<boolean>;
  /** Encrypts `source` to `evidence/<blob-id>.enc` under HKDF(DK, `file/<blob-id>`). */
  writeEvidence(blobId: BlobId, source: AsyncIterable<Uint8Array>): Promise<Result<void>>;
  readEvidence(blobId: BlobId, sink: PlaintextSink): Promise<Result<void>>;
  removeEvidence(blobId: BlobId): Promise<Result<void>>;
  /** A new encrypted temp file (BUILD-SPEC, Architecture, boundary 3). */
  tempFile(): TempFile;
  /** Copies the WAL into the database file and truncates it. */
  checkpoint(): Result<void>;
  /** Drops the cached keys, checkpoints, closes the database and empties `tmp/`. Idempotent. */
  close(): Promise<Result<void>>;
}

const BAD_ID = aaError("USER_INVALID_ARGUMENT", "Row id is invalid");
const CONFLICT = aaError("USER_CONFLICT", "The row conflicts with an existing row");
const sqlFailed = ioError("An engagement database statement failed");
const removeFailed = ioError("Removing an evidence file failed");

/** Runs a statement; a constraint violation is USER_CONFLICT, anything else INTERNAL_IO. */
function run<T>(statement: () => T): Result<T> {
  try {
    return ok(statement());
  } catch (cause) {
    const code = (cause as { code?: unknown } | null)?.code;
    const conflict = typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT");
    return err(conflict ? CONFLICT : sqlFailed(cause));
  }
}

const insertSql = (table: TableCodec<RecordSchema>): string => {
  const names = table.columns.map((column) => column.name);
  const values = names.map((name) => `$${name}`);
  return `INSERT INTO ${table.table} (${names.join(", ")}) VALUES (${values.join(", ")})`;
};

function engagementStore(db: Database, paths: EngagementPaths, keys: StoreKeys): EngagementStore {
  let closed: Promise<Result<void>> | undefined;
  const checkpoint = () => run(() => void db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
  const blob = async (blobId: BlobId) => {
    const path = evidencePath(paths, blobId);
    if (!path.ok) return path;
    const key = await keys.fileKey(blobId);
    return key.ok ? ok({ path: path.value, key: key.value }) : key;
  };
  return {
    paths,
    async insert(table, record) {
      const key = await keys.rowKey(table.table);
      const row = key.ok ? await encodeRow(table, key.value, record) : key;
      if (!row.ok) return row;
      return run(() => void db.query(insertSql(table)).run(row.value));
    },
    async get(table, id) {
      const rowId = rowIdOf(table, id);
      if (rowId === null) return err(BAD_ID);
      const key = await keys.rowKey(table.table);
      if (!key.ok) return key;
      const sql = `SELECT * FROM ${table.table} WHERE id = $id`;
      const row = run(() => db.query(sql).get({ id: rowId }) as Record<string, unknown> | null);
      if (!row.ok || row.value === null) return row.ok ? ok(null) : row;
      return decodeRow(table, key.value, row.value);
    },
    remove(table, id) {
      const rowId = rowIdOf(table, id);
      if (rowId === null) return err(BAD_ID);
      const sql = `DELETE FROM ${table.table} WHERE id = $id`;
      return run(() => db.query(sql).run({ id: rowId }).changes > 0);
    },
    async writeEvidence(blobId, source) {
      const target = await blob(blobId);
      return target.ok ? writeEncryptedFile(target.value.path, target.value.key, source) : target;
    },
    async readEvidence(blobId, sink) {
      const target = await blob(blobId);
      return target.ok ? readEncryptedFile(target.value.path, target.value.key, sink) : target;
    },
    async removeEvidence(blobId) {
      const path = evidencePath(paths, blobId);
      if (!path.ok) return path;
      return rm(path.value, { force: true }).then(
        () => ok(undefined),
        (cause: unknown) => err(removeFailed(cause)),
      );
    },
    tempFile: () => newTempFile(paths.temp, keys),
    checkpoint,
    close() {
      closed ??= (async () => {
        keys.dispose();
        const flushed = checkpoint();
        const shut = run(() => db.close(true));
        const cleared = await clearTempFolder(paths.temp);
        return [flushed, shut, cleared].find((result) => !result.ok) ?? ok(undefined);
      })();
      return closed;
    },
  };
}

/**
 * Opens the store of the engagement `session` unlocked, under `dataRoot`: creates any missing
 * folder of the layout, empties `tmp/`, opens the database with the required settings and
 * migrates it to the newest schema.
 */
export async function openStore(
  dataRoot: string,
  session: EngagementSession,
): Promise<Result<EngagementStore>> {
  const unlocked = session.rootKey();
  if (!unlocked.ok) return unlocked;
  const paths = engagementPaths(dataRoot, session.engagementId);
  if (!paths.ok) return paths;
  const folders = await ensureFolders(paths.value);
  if (!folders.ok) return folders;
  const cleared = await clearTempFolder(paths.value.temp);
  if (!cleared.ok) return cleared;
  const db = openDatabase(paths.value.database);
  if (!db.ok) return db;
  const migrated = migrate(db.value, MIGRATIONS);
  if (!migrated.ok) {
    db.value.close();
    return migrated;
  }
  return ok(engagementStore(db.value, paths.value, storeKeys(session)));
}
