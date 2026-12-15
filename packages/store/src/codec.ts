import {
  aaError,
  err,
  fromThrowable,
  isStoredInClear,
  ok,
  type RecordOf,
  type RecordSchema,
  type Result,
} from "@aa/core";
import { type AeadKey, columnAssociatedData, open, seal, zeroise } from "@aa/crypto";

/** A value SQLite stores in one column. */
export type SqlValue = string | number | Uint8Array | null;
export type SqlRow = Readonly<Record<string, SqlValue>>;

/** One field of a record and its column: snake case of the field name. */
export interface Column {
  readonly field: string;
  readonly name: string;
  readonly encrypted: boolean;
}

/**
 * How one table stores a core record schema. The columns, and which of them are encrypted, are
 * derived from the schema (BUILD-SPEC principle P7), never listed by hand. `version` is the row
 * format version bound into every encrypted value's associated data; bump it only together with a
 * migration that re-encrypts the table.
 */
export interface TableCodec<S extends RecordSchema> {
  readonly table: string;
  readonly version: number;
  readonly schema: S;
  readonly columns: readonly Column[];
}

const INVALID_ROW = aaError("USER_INVALID_ARGUMENT", "The record does not match its schema");
const TAMPERED = aaError("SECURITY_TAMPER_DETECTED", "A stored row was changed or is malformed");

const snakeCase = (field: string): string =>
  field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/**
 * Defines a table for `schema`. Throws TypeError (a programmer error) unless the schema has an `id`
 * field kept in clear and every table and column name is lowercase snake case: the names are
 * checked as associated-data parts, which also makes them safe as SQL identifiers.
 */
export function defineTable<S extends RecordSchema>(
  table: string,
  version: number,
  schema: S,
): TableCodec<S> {
  const columns = Object.entries(schema.shape).map(([field, fieldSchema]) => ({
    field,
    name: snakeCase(field),
    encrypted: !isStoredInClear(fieldSchema),
  }));
  if (!columns.some((column) => column.name === "id" && !column.encrypted)) {
    throw new TypeError(`${table} needs an id kept in clear`);
  }
  for (const { name } of columns) {
    columnAssociatedData({ table, column: name, rowId: "0", schemaVersion: version });
  }
  return Object.freeze({ table, version, schema, columns: Object.freeze(columns) });
}

/** The row id, checked against the schema's id before it is used in associated data or SQL. */
export function rowIdOf<S extends RecordSchema>(codec: TableCodec<S>, id: unknown): string | null {
  const parsed = codec.schema.shape.id?.safeParse(id);
  return parsed?.success === true ? (parsed.data as string) : null;
}

const associatedData = <S extends RecordSchema>(
  codec: TableCodec<S>,
  column: Column,
  rowId: string,
) =>
  columnAssociatedData({
    table: codec.table,
    column: column.name,
    rowId,
    schemaVersion: codec.version,
  });

function plainValue(value: unknown): SqlValue {
  if (value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  throw new TypeError("A field kept in clear must be a string or a number");
}

/**
 * The SQL row for a record: the record is validated first, fields in clear are stored as they are
 * and every other field is sealed as JSON (`null` when absent) under the table's row key, bound to
 * `aa1|<table>|<column>|<row-id>|<version>`.
 */
export async function encodeRow<S extends RecordSchema>(
  codec: TableCodec<S>,
  key: AeadKey,
  record: RecordOf<S>,
): Promise<Result<SqlRow>> {
  const parsed = codec.schema.safeParse(record);
  if (!parsed.success) return err(INVALID_ROW);
  const fields = parsed.data as Record<string, unknown>;
  const rowId = rowIdOf(codec, fields.id);
  if (rowId === null) return err(INVALID_ROW);
  const row: Record<string, SqlValue> = {};
  for (const column of codec.columns) {
    const value = fields[column.field];
    if (!column.encrypted) {
      row[column.name] = plainValue(value);
      continue;
    }
    const plaintext = new TextEncoder().encode(JSON.stringify(value ?? null));
    const sealed = await seal(key, plaintext, associatedData(codec, column, rowId));
    zeroise(plaintext);
    if (!sealed.ok) return sealed;
    row[column.name] = sealed.value;
  }
  return ok(row);
}

const parseJson = fromThrowable(
  (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  () => TAMPERED,
);

/** Opens one encrypted column; the decrypted bytes are zeroised once parsed. */
async function openColumn(key: AeadKey, value: unknown, ad: ReturnType<typeof associatedData>) {
  if (!(value instanceof Uint8Array)) return err(TAMPERED);
  const opened = await open(key, new Uint8Array(value), ad);
  if (!opened.ok) return opened;
  const parsed = parseJson(opened.value);
  zeroise(opened.value);
  return parsed;
}

/**
 * The record of a SQL row. The row id is validated before any associated data is built, every
 * encrypted column must open under its own place, and the result must match the schema; a row
 * that fails any check is SECURITY_TAMPER_DETECTED or SECURITY_DECRYPT_FAILED, never a throw.
 */
export async function decodeRow<S extends RecordSchema>(
  codec: TableCodec<S>,
  key: AeadKey,
  row: Readonly<Record<string, unknown>>,
): Promise<Result<RecordOf<S>>> {
  const rowId = rowIdOf(codec, row.id);
  if (rowId === null) return err(TAMPERED);
  const fields: Record<string, unknown> = {};
  for (const column of codec.columns) {
    const stored = row[column.name];
    const value = column.encrypted
      ? await openColumn(key, stored, associatedData(codec, column, rowId))
      : ok(stored);
    if (!value.ok) return value;
    if (value.value !== null && value.value !== undefined) fields[column.field] = value.value;
  }
  const parsed = codec.schema.safeParse(fields);
  return parsed.success ? ok(parsed.data) : err(TAMPERED);
}
