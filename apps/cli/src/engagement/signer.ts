import type { EngagementManifest, Result } from "@aa/core";
import { type AuditSigner, type EngagementSession, openAuditSigningKey } from "@aa/crypto";

/**
 * The engagement's audit signing key, opened under DK from its record in `engagement.toml`, for
 * the commands that sign beside the log (`aa seal`, `aa destroy`). Its public key is the one the
 * seal of an open log was checked against, so it also pins what the trail is verified with.
 */
export function auditSigner(
  manifest: EngagementManifest,
  session: EngagementSession,
): Promise<Result<AuditSigner>> {
  const root = session.rootKey();
  if (!root.ok) return Promise.resolve(root);
  return openAuditSigningKey(root.value, manifest.id, manifest.auditKey);
}
