import { AuditEntryHeader, type AuditProblemKind, type EngagementId } from "@aa/core";
import { sha256Of } from "@aa/crypto";
import type { SealedRow } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { encodeFields, type Field, isField } from "#src/canonical.ts";

/**
 * The hash chain (BUILD-SPEC P8; PRD, audit trail). Each entry's hash covers the engagement id and
 * every column of its row as stored, the sealed ones (when, who, what and the payload) included,
 * so the chain can be checked with no key: changing any byte of any entry changes its hash. Each entry stores the hash of the
 * one before it (`prevHash`), and the first links to a genesis value bound to the engagement, so
 * a chain cannot be moved to another engagement. The newest hash is the head that the seal signs.
 */

const ENTRY_TAG = "aa1-audit-entry";
const GENESIS_TAG = "aa1-audit-genesis";

export type ChainProblem = { readonly kind: AuditProblemKind; readonly seq: number };

/** What checking the stored rows gave: every entry's hash, or the first problem. */
export type ChainCheck =
  | { readonly ok: true; readonly hashes: readonly Uint8Array<ArrayBuffer>[] }
  | { readonly ok: false; readonly problem: ChainProblem };

/** The `prevHash` of the first entry. */
export const genesisHash = (engagementId: EngagementId): Uint8Array<ArrayBuffer> =>
  sha256Of(encodeFields([GENESIS_TAG, engagementId]));

/** The columns of a row, in table order, each with its name; null when a value is not a field. */
function rowFields(row: SealedRow): Field[] | null {
  const fields: Field[] = [];
  for (const { name } of AUDIT_TABLE.columns) {
    const value = row[name] ?? null;
    if (!isField(value)) return null;
    fields.push(name, value);
  }
  return fields;
}

/** The hash of one stored entry; null when the row holds a value no column can. */
export function entryHash(
  engagementId: EngagementId,
  row: SealedRow,
): Uint8Array<ArrayBuffer> | null {
  const fields = rowFields(row);
  return fields === null ? null : sha256Of(encodeFields([ENTRY_TAG, engagementId, ...fields]));
}

/**
 * The clear fields of a row as an entry header, or null when they are not one or a sealed column
 * holds anything but bytes.
 */
function headerOf(row: SealedRow): AuditEntryHeader | null {
  const fields: Record<string, unknown> = {};
  for (const column of AUDIT_TABLE.columns) {
    const value = row[column.name];
    if (!column.encrypted) fields[column.field] = value;
    else if (!(value instanceof Uint8Array)) return null;
  }
  const parsed = AuditEntryHeader.safeParse(fields);
  return parsed.success ? parsed.data : null;
}

/**
 * Checks the stored rows, ordered by sequence number: numbered 0, 1, 2… with none missing or
 * repeated (a deleted or moved entry), and each linking to the hash of the one before (an
 * edited, moved or replayed entry). Needs no key, so it cannot see what an entry records: that
 * the first is the engagement's creation is checked when the log is opened (recover.ts).
 */
export function checkChain(engagementId: EngagementId, rows: readonly SealedRow[]): ChainCheck {
  const hashes: Uint8Array<ArrayBuffer>[] = [];
  let previous = genesisHash(engagementId);
  const problem = (kind: AuditProblemKind, seq: number): ChainCheck => ({
    ok: false,
    problem: { kind, seq },
  });
  for (const [seq, row] of rows.entries()) {
    const header = headerOf(row);
    if (header === null) return problem("entry_malformed", seq);
    if (header.seq !== seq) return problem("sequence_gap", seq);
    if (header.prevHash !== previous.toHex()) return problem("chain_broken", seq);
    const hash = entryHash(engagementId, row);
    if (hash === null) return problem("entry_malformed", seq);
    hashes.push(hash);
    previous = hash;
  }
  return { ok: true, hashes };
}
