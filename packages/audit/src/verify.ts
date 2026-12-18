import {
  type AuditVerifyReport,
  EngagementId,
  type ExpectedHead,
  ok,
  type Result,
} from "@aa/core";
import { openSealedReader } from "@aa/store";
import { AUDIT_TABLE } from "@aa/store/audit";
import { inspect, sealTextOf } from "#src/inspect.ts";

export interface VerifyOptions {
  /** The engagement's 32-byte audit public key from a trusted copy; without it, the seal's own. */
  readonly publicKey?: Uint8Array | undefined;
  /**
   * A head recorded outside the data folder (issue #100): a log that does not reach it is
   * tampered (`rolled_back`).
   */
  readonly expectedHead?: ExpectedHead | undefined;
}

/**
 * `aa audit verify`: checks an engagement's audit log offline, with no unlock and no key but the
 * public key, reading the database read-only. A log that fails a check is an ok report with
 * status `tampered` and the first problem; an error is returned only when the log cannot be read
 * (USER_NOT_FOUND for an unknown engagement, USER_INVALID_ARGUMENT for a malformed id). Rollback
 * to an older genuinely signed state is caught only against a head recorded elsewhere.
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
    const { publicKey, expectedHead } = options;
    return ok((await inspect(id, rows.value, seal.value, publicKey, expectedHead)).report);
  } finally {
    reader.value.close();
  }
}
