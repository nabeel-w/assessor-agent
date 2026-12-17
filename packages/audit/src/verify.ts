import { type AuditVerifyReport, EngagementId, ok, type Result } from "@aa/core";
import { openSealedReader } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { inspect, sealTextOf } from "#src/inspect.ts";

export interface VerifyOptions {
  /** The engagement's 32-byte audit public key from a trusted copy; without it, the seal's own. */
  readonly publicKey?: Uint8Array | undefined;
}

/**
 * `aa audit verify`: checks an engagement's audit log offline, with no unlock and no key but the
 * public key, reading the database read-only. A log that fails a check is an ok report with
 * status `tampered` and the first problem; an error is returned only when the log cannot be read
 * (USER_NOT_FOUND for an unknown engagement, USER_INVALID_ARGUMENT for a malformed id).
 */
export async function verifyAuditLog(
  dataRoot: string,
  engagementId: string,
  options: VerifyOptions = {},
): Promise<Result<AuditVerifyReport>> {
  const reader = openSealedReader(dataRoot, engagementId);
  if (!reader.ok) return reader;
  try {
    const rows = reader.value.sealedRows(AUDIT_TABLE, "seq");
    if (!rows.ok) return rows;
    const seal = sealTextOf(await reader.value.readSeal());
    if (!seal.ok) return seal;
    const id = EngagementId.parse(engagementId);
    return ok((await inspect(id, rows.value, seal.value, options.publicKey)).report);
  } finally {
    reader.value.close();
  }
}
