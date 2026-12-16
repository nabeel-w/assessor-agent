import {
  AUDIT_SEAL_FORMAT_VERSION,
  type AuditProblemKind,
  AuditSeal,
  aaError,
  type EngagementId,
  map,
  parseJson,
  type Result,
} from "@aa/core";
import { type AuditSigner, importVerifyKey, sign, verify } from "@aa/crypto";
import { encodeFields } from "#src/canonical.ts";

/**
 * `audit/seal.json`: the chain head signed with the engagement's audit key (Ed25519). The signed
 * message is the canonical encoding of every field but the signature, under its own tag, so a
 * signature over anything else (an entry hash, a key check) can never pass as a seal.
 */

const HEAD_TAG = "aa1-audit-head";
const MALFORMED = aaError("SECURITY_TAMPER_DETECTED", "The audit seal is malformed");

/** A seal without its signature: what is signed. */
export type SealBody = Omit<AuditSeal, "signature">;

const message = (body: SealBody): Uint8Array<ArrayBuffer> =>
  encodeFields([
    HEAD_TAG,
    body.formatVersion,
    body.engagementId,
    body.entries,
    body.head,
    body.at,
    body.publicKey,
  ]);

/** The signed head of a chain of `entries` entries ending in `head`. */
export async function signSeal(
  signer: AuditSigner,
  head: { engagementId: EngagementId; entries: number; head: string; at: string },
): Promise<Result<AuditSeal>> {
  const body: SealBody = {
    formatVersion: AUDIT_SEAL_FORMAT_VERSION,
    ...head,
    publicKey: signer.publicKey.toBase64(),
  };
  const signature = await sign(signer.key, message(body));
  return map(signature, (bytes) => ({ ...body, signature: bytes.toBase64() }));
}

/** The seal file's text, one JSON document. */
export const sealText = (seal: AuditSeal): string => `${JSON.stringify(seal, null, 2)}\n`;

/** A seal whose signature verified, or why it did not. */
export type SealCheck =
  | { readonly ok: true; readonly seal: AuditSeal; readonly publicKey: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly kind: AuditProblemKind };

/**
 * Checks a seal's text: well formed, for this engagement, made with the pinned public key when
 * one is given, and signed by its key. Without a pin the seal's own key is used, which proves the
 * chain consistent but not who signed it: compare the key's fingerprint with a recorded copy.
 */
export async function checkSeal(
  text: string | null,
  engagementId: EngagementId,
  pinned: Uint8Array | undefined,
): Promise<SealCheck> {
  if (text === null) return { ok: false, kind: "seal_missing" };
  const parsed = parseJson(AuditSeal, text, () => MALFORMED);
  if (!parsed.ok) return { ok: false, kind: "seal_malformed" };
  const { signature, ...body } = parsed.value;
  if (body.engagementId !== engagementId) return { ok: false, kind: "seal_other_engagement" };
  const publicKey = Uint8Array.fromBase64(body.publicKey);
  if (pinned !== undefined && publicKey.toHex() !== pinned.toHex()) {
    return { ok: false, kind: "public_key_mismatch" };
  }
  const key = await importVerifyKey(publicKey);
  const verified = key.ok
    ? await verify(key.value, message(body), Uint8Array.fromBase64(signature))
    : key;
  return verified.ok
    ? { ok: true, seal: parsed.value, publicKey }
    : { ok: false, kind: "signature_invalid" };
}
