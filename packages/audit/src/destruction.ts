import {
  aaError,
  DESTRUCTION_RECORD_FORMAT_VERSION,
  DestructionRecord,
  err,
  map,
  ok,
  parseJson,
  type Result,
} from "@aa/core";
import { type AuditSigner, importVerifyKey, sign, verify } from "@aa/crypto";
import { encodeFields } from "#src/canonical.ts";
import { documentText } from "#src/signed.ts";

/**
 * The signed record `aa destroy` keeps after it erases an engagement (SR-13). It is signed with the
 * engagement's audit key over the canonical encoding of every field but the signature, under a
 * tag of its own, so it can never pass as a seal and a seal can never pass as it.
 */

const DESTRUCTION_TAG = "aa1-destruction";
const MALFORMED = aaError("SECURITY_TAMPER_DETECTED", "The destruction record is malformed");
const BAD_SIGNATURE = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The destruction record's signature does not verify",
);
const OTHER_KEY = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The destruction record was signed with a key other than the one given",
);

type RecordBody = Omit<DestructionRecord, "signature">;

/** What the caller states; the format version and the public key are the signer's. */
export type DestructionFacts = Omit<RecordBody, "formatVersion" | "publicKey">;

const message = (body: RecordBody): Uint8Array<ArrayBuffer> =>
  encodeFields([
    DESTRUCTION_TAG,
    body.formatVersion,
    body.engagementId,
    body.destroyedAt,
    body.auditStatus,
    body.auditEntries,
    body.auditHead,
    body.publicKey,
  ]);

/** Signs a destruction record with the engagement's audit key, while it is still unlocked. */
export async function signDestructionRecord(
  signer: AuditSigner,
  facts: DestructionFacts,
): Promise<Result<DestructionRecord>> {
  const body: RecordBody = {
    formatVersion: DESTRUCTION_RECORD_FORMAT_VERSION,
    ...facts,
    publicKey: signer.publicKey.toBase64(),
  };
  const signature = await sign(signer.key, message(body));
  return map(signature, (bytes) => ({ ...body, signature: bytes.toBase64() }));
}

/** A record file's text, as `aa destroy` writes it. */
export const destructionRecordText = (record: DestructionRecord): string => documentText(record);

/**
 * Checks a destruction record offline: well formed, made with `publicKey` (the audit public key
 * recorded at `aa init`) and signed by it. Anything else is SECURITY_TAMPER_DETECTED. With no
 * `publicKey` (none was pinned), it checks only that the record is signed by the key it names,
 * which shows it is intact but not whose it is.
 */
export async function checkDestructionRecord(
  text: string,
  publicKey: Uint8Array | undefined,
): Promise<Result<DestructionRecord>> {
  const parsed = parseJson(DestructionRecord, text, () => MALFORMED);
  if (!parsed.ok) return parsed;
  const { signature, ...body } = parsed.value;
  const recordKey = Uint8Array.fromBase64(body.publicKey);
  if (publicKey !== undefined && recordKey.toHex() !== publicKey.toHex()) return err(OTHER_KEY);
  const key = await importVerifyKey(recordKey);
  if (!key.ok) return err(BAD_SIGNATURE);
  const verified = await verify(key.value, message(body), Uint8Array.fromBase64(signature));
  return verified.ok ? ok(parsed.value) : err(BAD_SIGNATURE);
}
