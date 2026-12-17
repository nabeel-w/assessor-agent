import { rm } from "node:fs/promises";
import { type AuditLog, auditTrailJsonl, readAuditTrail } from "@aa/audit";
import { type AuditExportReport, ok, type Result } from "@aa/core";
import type { EngagementStore } from "@aa/store";
import { writeNewFile } from "#src/files.ts";

export interface AuditExportInput {
  readonly store: EngagementStore;
  readonly log: AuditLog;
  /** The engagement's audit public key, from its signing key opened under DK. */
  readonly publicKey: Uint8Array;
  /** A new file for the trail; its folder must exist. */
  readonly out: string;
}

/**
 * `aa audit export` (FR-36): writes the engagement's audit trail, decrypted, as JSON Lines to a
 * new file the assessor names (BUILD-SPEC, Runtime rules), then records `audit.exported`. The
 * trail is checked against the signed head first and ends there; if the record cannot be
 * written, the file is removed again, so no unaudited copy is left.
 */
export async function exportAuditTrail(
  input: AuditExportInput,
): Promise<Result<AuditExportReport>> {
  const { store, out } = input;
  const trail = await readAuditTrail(store, input.publicKey);
  if (!trail.ok) return trail;
  const written = await writeNewFile(out, auditTrailJsonl(trail.value.entries));
  if (!written.ok) return written;
  const { head } = trail.value;
  const audited = await input.log.append("assessor", {
    action: "audit.exported",
    payload: { entries: head.entries },
  });
  if (!audited.ok) {
    await rm(out, { force: true }).catch(() => undefined);
    return audited;
  }
  return ok({ engagementId: store.engagementId, entries: head.entries, head: head.head });
}
