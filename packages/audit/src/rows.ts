import {
  type AuditEvent,
  aaError,
  type EngagementId,
  err,
  type LockReason,
  ok,
  type RecordSchema,
  type Result,
  type TableRowsDigest,
} from "@aa/core";
import { sha256, sha256Of } from "@aa/crypto";
import {
  CHUNKS_TABLE,
  DECISIONS_TABLE,
  ENGAGEMENT_TABLE,
  type EngagementStore,
  EVIDENCE_FILES_TABLE,
  INGEST_ATTEMPTS_TABLE,
  MEMORY_ITEMS_TABLE,
  MEMORY_VECTORS_TABLE,
  PROPOSALS_TABLE,
  RFIS_TABLE,
  RULE_SETTINGS_TABLE,
  type SealedRow,
  SCOPE_MARKS_TABLE,
  type TableCodec,
} from "@aa/store";
import { encodeFields, type Field, isField } from "#src/canonical.ts";

/**
 * Row-level replay, rollback and deletion (issue #102). The hash chain covers only `audit_log`:
 * a sealed row of another table copied back from an older state still authenticates under DK.
 * So each lock records, in its `engagement.locked` entry, a digest of every other table the
 * engagement keeps rows in, and the next unlock checks the stored rows against it (decision 0006).
 * The search indexes are left out: they are derived from the chunks and rebuilt from them.
 */
export const DIGESTED_TABLES: readonly TableCodec<RecordSchema>[] = [
  ENGAGEMENT_TABLE,
  EVIDENCE_FILES_TABLE,
  CHUNKS_TABLE,
  INGEST_ATTEMPTS_TABLE,
  MEMORY_ITEMS_TABLE,
  MEMORY_VECTORS_TABLE,
  RULE_SETTINGS_TABLE,
  RFIS_TABLE,
  SCOPE_MARKS_TABLE,
  PROPOSALS_TABLE,
  DECISIONS_TABLE,
];

const ROW_TAG = "aa1-row";
const TABLE_TAG = "aa1-table-rows";
const MALFORMED = aaError("SECURITY_TAMPER_DETECTED", "A stored row holds a value no column can");
export const ROWS_CHANGED = aaError(
  "SECURITY_TAMPER_DETECTED",
  "Stored rows do not match what the audit log recorded at the last lock: rows were replayed, rolled back or deleted",
);

type Table = TableCodec<RecordSchema>;

/**
 * The hash of one stored row: the engagement id, the table, then every column in table order with
 * its name, sealed ones as stored, in the canonical encoding the chain uses, under its own tag.
 * Null when the row holds a value no column can.
 */
function rowHash(engagementId: EngagementId, table: Table, row: SealedRow) {
  const fields: Field[] = [ROW_TAG, engagementId, table.table];
  for (const { name } of table.columns) {
    const value = row[name] ?? null;
    if (!isField(value)) return null;
    fields.push(name, value);
  }
  return sha256Of(encodeFields(fields));
}

/** One table's digest, reading its rows one at a time in id order. */
function tableDigest(store: EngagementStore, table: Table): Result<TableRowsDigest> {
  const hasher = sha256();
  hasher.update(encodeFields([TABLE_TAG, store.engagementId, table.table]));
  let malformed = false;
  const count = store.eachSealedRow(table, "id", (row) => {
    const hash = rowHash(store.engagementId, table, row);
    if (hash === null) malformed = true;
    else hasher.update(hash);
  });
  if (!count.ok) return count;
  if (malformed) return err(MALFORMED);
  return ok({ table: table.table, count: count.value, digest: hasher.digest().toHex() });
}

/** The digest of every table in `DIGESTED_TABLES`, for the `engagement.locked` entry. */
export function digestRows(store: EngagementStore): Result<TableRowsDigest[]> {
  const digests: TableRowsDigest[] = [];
  for (const table of DIGESTED_TABLES) {
    const digest = tableDigest(store, table);
    if (!digest.ok) return digest;
    digests.push(digest.value);
  }
  return ok(digests);
}

/** The `engagement.locked` event for a lock with `reason`, with the digest of the stored rows. */
export function lockedEvent(
  store: EngagementStore,
  reason: LockReason,
): Result<Extract<AuditEvent, { action: "engagement.locked" }>> {
  const rows = digestRows(store);
  if (!rows.ok) return rows;
  return ok({ action: "engagement.locked", payload: { reason, rows: rows.value } });
}

/**
 * Checks the stored rows against the digests the last lock recorded: every table it names must
 * hold exactly those rows. A table it does not name (one added by a later version) is not
 * checked. Any difference is SECURITY_TAMPER_DETECTED.
 */
export function checkRows(
  store: EngagementStore,
  recorded: readonly TableRowsDigest[],
): Result<void> {
  for (const expected of recorded) {
    const table = DIGESTED_TABLES.find((candidate) => candidate.table === expected.table);
    if (table === undefined) return err(ROWS_CHANGED);
    const now = tableDigest(store, table);
    if (!now.ok) return now;
    if (now.value.count !== expected.count || now.value.digest !== expected.digest) {
      return err(ROWS_CHANGED);
    }
  }
  return ok(undefined);
}
