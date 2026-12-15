import type { Branded } from "#src/brand.ts";

/**
 * Associated data bound into an AEAD seal. It is authenticated, not encrypted: opening with
 * different associated data fails, so a sealed value cannot be moved to another place.
 */
export type AssociatedData = Branded<Uint8Array<ArrayBuffer>, "AssociatedData">;

/** Version tag that starts every associated-data string. */
const AD_VERSION = "aa1";
const SEPARATOR = "|";

/** A table or column name: lowercase snake case. Never contains the separator. */
export const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;
/** A row id: a lowercase UUIDv7 or a sequence number. Never contains the separator. */
const ROW_ID = /^[0-9a-z][0-9a-z-]{0,63}$/;

/** Where an encrypted column value lives (BUILD-SPEC, Encryption formats, Columns). */
export interface ColumnContext {
  readonly table: string;
  readonly column: string;
  readonly rowId: string;
  readonly schemaVersion: number;
}

/** Throws: an invalid part is a programmer error, never a runtime condition. */
export function requireMatch(value: string, pattern: RegExp, what: string): string {
  if (!pattern.test(value)) throw new TypeError(`${what} has an invalid format`);
  return value;
}

/**
 * `aa1|<table>|<column>|<row-id>|<schema-version>`, UTF-8 encoded. Every part is checked against
 * a format without the separator, so two different contexts never encode to the same bytes.
 */
export function columnAssociatedData(context: ColumnContext): AssociatedData {
  if (!Number.isSafeInteger(context.schemaVersion) || context.schemaVersion < 1) {
    throw new TypeError("schemaVersion must be a positive integer");
  }
  const parts = [
    AD_VERSION,
    requireMatch(context.table, IDENTIFIER, "table"),
    requireMatch(context.column, IDENTIFIER, "column"),
    requireMatch(context.rowId, ROW_ID, "rowId"),
    String(context.schemaVersion),
  ];
  return new TextEncoder().encode(parts.join(SEPARATOR)) as AssociatedData;
}
