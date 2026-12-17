import { type AuditEntry, err, ok, type Result } from "@aa/core";
import type { EngagementStore } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { inspect, sealTextOf } from "#src/inspect.ts";
import type { AuditHead } from "#src/log.ts";
import { openEntries, TAMPERED } from "#src/recover.ts";

/** Every entry of an engagement's log, opened, and the signed head they end in. */
export interface AuditTrail {
  readonly entries: readonly AuditEntry[];
  readonly head: AuditHead;
}

/**
 * The decrypted trail for `aa audit export` and `aa seal` (FR-36), while the engagement is
 * unlocked: the stored chain is checked against `audit/seal.json` with `publicKey` (the signer's,
 * opened under DK) pinned, and must be intact with no unsigned entry, then every entry is opened
 * with the data key. Anything else is SECURITY_TAMPER_DETECTED.
 */
export async function readAuditTrail(
  store: EngagementStore,
  publicKey: Uint8Array,
): Promise<Result<AuditTrail>> {
  const rows = store.sealedRows(AUDIT_TABLE, "seq");
  if (!rows.ok) return rows;
  const seal = sealTextOf(await store.readSeal());
  if (!seal.ok) return seal;
  const { report } = await inspect(store.engagementId, rows.value, seal.value, publicKey);
  if (report.status !== "intact" || report.head === null) return err(TAMPERED);
  const entries = await openEntries(store, rows.value);
  if (!entries.ok) return entries;
  return ok({ entries: entries.value, head: { entries: report.entries, head: report.head } });
}

/** The trail as JSON Lines: one entry a line, in sequence order. */
export const auditTrailJsonl = (entries: readonly AuditEntry[]): string =>
  entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");
