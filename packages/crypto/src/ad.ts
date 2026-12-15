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

/** Throws unless `version` is a positive integer; a programmer error, like an invalid part. */
function requireVersion(version: number, what: string): string {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new TypeError(`${what} must be a positive integer`);
  }
  return String(version);
}

const encode = (parts: readonly string[]): AssociatedData =>
  new TextEncoder().encode(parts.join(SEPARATOR)) as AssociatedData;

/**
 * `aa1|<table>|<column>|<row-id>|<schema-version>`, UTF-8 encoded. Every part is checked against
 * a format without the separator, so two different contexts never encode to the same bytes.
 */
export function columnAssociatedData(context: ColumnContext): AssociatedData {
  const schemaVersion = requireVersion(context.schemaVersion, "schemaVersion");
  return encode([
    AD_VERSION,
    requireMatch(context.table, IDENTIFIER, "table"),
    requireMatch(context.column, IDENTIFIER, "column"),
    requireMatch(context.rowId, ROW_ID, "rowId"),
    schemaVersion,
  ]);
}

/**
 * Tag of the associated data of a wrapped engagement data key. It differs from `AD_VERSION` in
 * the first part, so no wrap's associated data can equal any column's: the two are separate
 * domains whatever tables are added later.
 */
const WRAP_TAG = "aa1-wrap";

/** Which wrap of which engagement's data key (BUILD-SPEC, Key hierarchy). */
export interface WrapContext {
  readonly engagementId: string;
  /** The wrap's slot in `engagement.toml`, such as `passphrase`. */
  readonly slot: string;
  readonly formatVersion: number;
}

/** `aa1-wrap|<engagement-id>|<slot>|<format-version>`, UTF-8 encoded; parts checked as above. */
export function wrapAssociatedData(context: WrapContext): AssociatedData {
  const formatVersion = requireVersion(context.formatVersion, "formatVersion");
  return encode([
    WRAP_TAG,
    requireMatch(context.engagementId, ROW_ID, "engagementId"),
    requireMatch(context.slot, IDENTIFIER, "slot"),
    formatVersion,
  ]);
}
