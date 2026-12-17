import type { Database } from "bun:sqlite";
import { aaError, err, ok, type RecordSchema, type Result } from "@aa/core";
import type { SealedRow, TableCodec } from "#src/codec.ts";
import { ioError } from "#src/io-error.ts";
import { isOwnTable, NOT_OUR_TABLE } from "#src/tables.ts";

const CONFLICT = aaError("USER_CONFLICT", "The row conflicts with an existing row");
const sqlFailed = ioError("An engagement database statement failed");

/** Runs a statement; a constraint violation is USER_CONFLICT, anything else INTERNAL_IO. */
export function run<T>(statement: () => T): Result<T> {
  try {
    return ok(statement());
  } catch (cause) {
    const code = (cause as { code?: unknown } | null)?.code;
    const conflict = typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT");
    return err(conflict ? CONFLICT : sqlFailed(cause));
  }
}

export const insertSql = (table: TableCodec<RecordSchema>): string => {
  const names = table.columns.map((column) => column.name);
  const values = names.map((name) => `$${name}`);
  return `INSERT INTO ${table.table} (${names.join(", ")}) VALUES (${values.join(", ")})`;
};

/** Sets every column but the id of the row with the record's id. */
export const updateSql = (table: TableCodec<RecordSchema>): string => {
  const names = table.columns.map((column) => column.name).filter((name) => name !== "id");
  const sets = names.map((name) => `${name} = $${name}`);
  return `UPDATE ${table.table} SET ${sets.join(", ")} WHERE id = $id`;
};

const tableExists = (db: Database, name: string): boolean =>
  db.query("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = $name").get({ name }) !==
  null;

/**
 * Every row of `table` as stored, ordered by its clear column `orderBy`; none when the table does
 * not exist yet (a database at an older schema version). The rows are neither decrypted nor
 * authenticated: they are only for hashing into a signed chain (the audit log), whose signature
 * authenticates them. Read records through `get`, which checks every cell. Only the store's own
 * tables are read (tables.ts). `orderBy` must be a clear column of the table; anything else is a
 * programmer error (TypeError).
 */
export function selectSealedRows(
  db: Database,
  table: TableCodec<RecordSchema>,
  orderBy: string,
): Result<SealedRow[]> {
  if (!isOwnTable(table)) return err(NOT_OUR_TABLE);
  if (!table.columns.some((column) => column.name === orderBy && !column.encrypted)) {
    throw new TypeError(`${table.table} has no clear column ${orderBy}`);
  }
  return run(() =>
    tableExists(db, table.table)
      ? (db.query(`SELECT * FROM ${table.table} ORDER BY ${orderBy}`).all() as SealedRow[])
      : [],
  );
}
