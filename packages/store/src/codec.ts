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
import { type AeadKey, columnAssociatedData, open, seal, sha256Of, zeroise } from "@aa/crypto";
import { frameCell, isSizeClass, MIN_PADDED_BYTES, unframeCell } from "#src/cell.ts";

/** A value SQLite stores in one column. */
export type SqlValue = string | number | Uint8Array | null;
/** A row exactly as SQLite stores it: clear columns as they are, encrypted columns sealed. */
export type SealedRow = Readonly<Record<string, SqlValue>>;

/**
 * One field of a record and its column: snake case of the field name. `padFloor` is the smallest
 * size class an encrypted value is padded to (cell.ts).
 */
export interface Column {
  readonly field: string;
  readonly name: string;
  readonly encrypted: boolean;
  readonly padFloor: number;
}

/** Per-field padding floors, for fields whose few values must all seal to one size. */
export interface TableOptions<S extends RecordSchema> {
  readonly padFloor?: Partial<Record<keyof S["shape"] & string, number>>;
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
 * field kept in clear and at least one encrypted field (which carries the row's clear-column
 * binding), every padding floor is a size class of an encrypted field, and every table and column
 * name is lowercase snake case: the names are checked as associated-data parts, which also makes
 * them safe as SQL identifiers.
 */
export function defineTable<S extends RecordSchema>(
  table: string,
  version: number,
  schema: S,
  options: TableOptions<S> = {},
): TableCodec<S> {
  const floors: Readonly<Record<string, number | undefined>> = options.padFloor ?? {};
  const columns = Object.entries(schema.shape).map(([field, fieldSchema]) => ({
    field,
    name: snakeCase(field),
    encrypted: !isStoredInClear(fieldSchema),
    padFloor: floors[field] ?? MIN_PADDED_BYTES,
  }));
  if (!columns.some((column) => column.name === "id" && !column.encrypted)) {
    throw new TypeError(`${table} needs an id kept in clear`);
  }
  if (!columns.some((column) => column.encrypted)) {
    throw new TypeError(`${table} needs an encrypted field to bind its clear columns`);
  }
  for (const [field, floor] of Object.entries(floors)) {
    const column = columns.find((candidate) => candidate.field === field);
    if (column?.encrypted !== true || floor === undefined || !isSizeClass(floor)) {
      throw new TypeError(`${table}.${field} has an invalid padding floor`);
    }
  }
  for (const { name } of columns) {
    columnAssociatedData({ table, column: name, rowId: "0", schemaVersion: version });
  }
  const frozen = Object.freeze(columns.map((column) => Object.freeze(column)));
  return Object.freeze({ table, version, schema, columns: frozen });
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

const clearColumns = <S extends RecordSchema>(codec: TableCodec<S>) =>
  codec.columns.filter((column) => !column.encrypted);

/**
 * The binding of a row's clear columns: SHA-256 of the JSON list of `[column, value]` pairs, in
 * schema order. Every encrypted cell of the row seals it (cell.ts), so changing any clear column
 * on disk (a blob id, a chunk's file id, a classification, a state, a timestamp) makes the row
 * fail to decode. Null when a clear value is not one SQLite text, integer or null could hold.
 */
function clearBinding<S extends RecordSchema>(
  codec: TableCodec<S>,
  values: Readonly<Record<string, unknown>>,
): Uint8Array | null {
  const pairs: [string, SqlValue][] = [];
  for (const { name } of clearColumns(codec)) {
    const value = values[name] ?? null;
    if (value !== null && typeof value !== "string" && typeof value !== "number") return null;
    pairs.push([name, value]);
  }
  return sha256Of(new TextEncoder().encode(JSON.stringify(pairs)));
}

/**
 * The SQL row for a record: the record is validated first, fields in clear are stored as they are
 * and every other field is sealed as padded JSON (`null` when absent), together with the row's
 * clear-column binding, under the table's row key and bound to
 * `aa1|<table>|<column>|<row-id>|<version>`.
 */
export async function encodeRow<S extends RecordSchema>(
  codec: TableCodec<S>,
  key: AeadKey,
  record: RecordOf<S>,
): Promise<Result<SealedRow>> {
  const parsed = codec.schema.safeParse(record);
  if (!parsed.success) return err(INVALID_ROW);
  const fields = parsed.data as Record<string, unknown>;
  const rowId = rowIdOf(codec, fields.id);
  if (rowId === null) return err(INVALID_ROW);
  const row: Record<string, SqlValue> = {};
  for (const column of clearColumns(codec)) row[column.name] = plainValue(fields[column.field]);
  const binding = clearBinding(codec, row);
  if (binding === null) return err(INVALID_ROW);
  for (const column of codec.columns.filter((candidate) => candidate.encrypted)) {
    const json = new TextEncoder().encode(JSON.stringify(fields[column.field] ?? null));
    const plaintext = frameCell(binding, json, column.padFloor);
    zeroise(json);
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

interface CellPlace {
  readonly key: AeadKey;
  readonly ad: ReturnType<typeof associatedData>;
  readonly binding: Uint8Array;
  readonly padFloor: number;
}

/** Opens one encrypted cell of the row `place` binds; the decrypted bytes are zeroised once parsed. */
async function openColumn(value: unknown, place: CellPlace): Promise<Result<unknown>> {
  if (!(value instanceof Uint8Array)) return err(TAMPERED);
  const opened = await open(place.key, new Uint8Array(value), place.ad);
  if (!opened.ok) return opened;
  const json = unframeCell(opened.value, place.binding, place.padFloor);
  const parsed = json.ok ? parseJson(json.value) : json;
  zeroise(opened.value);
  return parsed;
}

/**
 * The record of a SQL row. The row id is validated before any associated data is built, every
 * encrypted column must open under its own place and carry this row's clear-column binding with
 * canonical padding, and the result must match the schema; a row that fails any check is
 * SECURITY_TAMPER_DETECTED or SECURITY_DECRYPT_FAILED, never a throw. With `only`, the encrypted
 * columns of other fields are neither read nor opened, and the record holds only `only` and the
 * fields kept in clear, each checked against its own field schema.
 */
export async function decodeRow<S extends RecordSchema>(
  codec: TableCodec<S>,
  key: AeadKey,
  row: Readonly<Record<string, unknown>>,
  only?: ReadonlySet<string>,
): Promise<Result<RecordOf<S>>> {
  const rowId = rowIdOf(codec, row.id);
  if (rowId === null) return err(TAMPERED);
  const binding = clearBinding(codec, row);
  if (binding === null) return err(TAMPERED);
  const fields: Record<string, unknown> = {};
  const columns = decodedColumns(codec, only);
  for (const column of columns) {
    const stored = row[column.name];
    const place = () => ({
      key,
      ad: associatedData(codec, column, rowId),
      binding,
      padFloor: column.padFloor,
    });
    const value = column.encrypted ? await openColumn(stored, place()) : ok(stored);
    if (!value.ok) return value;
    if (value.value !== null && value.value !== undefined) fields[column.field] = value.value;
  }
  if (only !== undefined) return checkFields(codec, columns, fields);
  const parsed = codec.schema.safeParse(fields);
  return parsed.success ? ok(parsed.data) : err(TAMPERED);
}

/**
 * Some fields of a record, each checked against its own field schema: the schema's checks that
 * span fields need fields that were not read.
 */
function checkFields<S extends RecordSchema>(
  codec: TableCodec<S>,
  columns: readonly Column[],
  fields: Record<string, unknown>,
): Result<RecordOf<S>> {
  const checked: Record<string, unknown> = {};
  for (const { field } of columns) {
    const parsed = codec.schema.shape[field]?.safeParse(fields[field]);
    if (parsed?.success !== true) return err(TAMPERED);
    if (parsed.data !== undefined) checked[field] = parsed.data;
  }
  return ok(checked as RecordOf<S>);
}

/** The columns a decode reads: all, or those kept in clear and the encrypted ones of `only`. */
export const decodedColumns = <S extends RecordSchema>(
  codec: TableCodec<S>,
  only: ReadonlySet<string> | undefined,
): readonly Column[] =>
  only === undefined
    ? codec.columns
    : codec.columns.filter((column) => !column.encrypted || only.has(column.field));
