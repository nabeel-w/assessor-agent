import {
  AUDIT_SIGNING_KEY_FORMAT_VERSION,
  AuditSigningKeyRecord,
  aaError,
  type EngagementId,
  err,
  ok,
  type Result,
} from "@aa/core";
import { wrapAssociatedData } from "#src/ad.ts";
import { open, seal } from "#src/aead.ts";
import { aeadKeyLabel, deriveAeadKey, type RootKey } from "#src/kdf.ts";
import {
  generateSigningKeyPair,
  importSigningKey,
  importVerifyKey,
  type SigningKey,
  sign,
  type VerifyKey,
  verify,
} from "#src/sign.ts";
import { zeroise } from "#src/zeroise.ts";

/** The audit signing key in use: the private key (non-extractable) and its public key. */
export interface AuditSigner {
  readonly key: SigningKey;
  readonly verifyKey: VerifyKey;
  /** The 32-byte public key, as the seal records it. */
  readonly publicKey: Uint8Array<ArrayBuffer>;
}

const BAD_RECORD = aaError("SECURITY_REFUSED", "The audit signing key record is malformed");
const NOT_A_PAIR = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The audit signing key does not match its public key",
);

/** Binds the sealed seed to its engagement and slot, apart from every data-key wrap. */
const auditKeyAd = (engagementId: EngagementId) =>
  wrapAssociatedData({
    engagementId,
    slot: "audit_signing",
    formatVersion: AUDIT_SIGNING_KEY_FORMAT_VERSION,
  });

const PAIR_CHECK = new TextEncoder().encode("aa1-audit-key-pair-check");

/**
 * The signer of a seed, checked against `publicKey` by signing and verifying a fixed message:
 * the public key sits outside the sealed seed, so a record whose public key was swapped is
 * refused here rather than signing heads that its own key cannot verify. The caller zeroises
 * `seed`.
 */
async function signerOf(
  seed: Uint8Array<ArrayBuffer>,
  publicKey: Uint8Array<ArrayBuffer>,
): Promise<Result<AuditSigner>> {
  const key = await importSigningKey(seed);
  if (!key.ok) return key;
  const verifyKey = await importVerifyKey(publicKey);
  if (!verifyKey.ok) return err(NOT_A_PAIR);
  const signature = await sign(key.value, PAIR_CHECK);
  if (!signature.ok) return signature;
  const paired = await verify(verifyKey.value, PAIR_CHECK, signature.value);
  if (!paired.ok) return err(NOT_A_PAIR);
  return ok({ key: key.value, verifyKey: verifyKey.value, publicKey });
}

/**
 * A new audit signing key for an engagement (BUILD-SPEC, Key hierarchy: an Ed25519 private key
 * wrapped under DK). The seed is sealed under HKDF(DK, `audit/signing`), bound to the engagement,
 * and zeroised; `record` goes to `engagement.toml`, and no key material reaches the disk in clear.
 */
export async function createAuditSigningKey(
  root: RootKey,
  engagementId: EngagementId,
): Promise<Result<{ record: AuditSigningKeyRecord; signer: AuditSigner }>> {
  const pair = await generateSigningKeyPair();
  if (!pair.ok) return pair;
  const { seed, publicKey } = pair.value;
  try {
    const wrapKey = await deriveAeadKey(root, aeadKeyLabel.auditSigning);
    if (!wrapKey.ok) return wrapKey;
    const sealed = await seal(wrapKey.value, seed, auditKeyAd(engagementId));
    if (!sealed.ok) return sealed;
    const signer = await signerOf(seed, publicKey);
    if (!signer.ok) return signer;
    const record: AuditSigningKeyRecord = {
      formatVersion: AUDIT_SIGNING_KEY_FORMAT_VERSION,
      publicKey: publicKey.toBase64(),
      sealed: sealed.value.toBase64(),
    };
    return ok({ record, signer: signer.value });
  } finally {
    zeroise(seed);
  }
}

/**
 * The audit signer from its record, once the engagement is unlocked. A changed record, another
 * engagement's record or another DK is SECURITY_DECRYPT_FAILED; a public key that is not the
 * seed's own is SECURITY_TAMPER_DETECTED; a malformed record is SECURITY_REFUSED.
 */
export async function openAuditSigningKey(
  root: RootKey,
  engagementId: EngagementId,
  record: AuditSigningKeyRecord,
): Promise<Result<AuditSigner>> {
  const parsed = AuditSigningKeyRecord.safeParse(record);
  if (!parsed.success) return err(BAD_RECORD);
  const wrapKey = await deriveAeadKey(root, aeadKeyLabel.auditSigning);
  if (!wrapKey.ok) return wrapKey;
  const sealed = Uint8Array.fromBase64(parsed.data.sealed);
  const seed = await open(wrapKey.value, sealed, auditKeyAd(engagementId));
  if (!seed.ok) return seed;
  try {
    return await signerOf(seed.value, Uint8Array.fromBase64(parsed.data.publicKey));
  } finally {
    zeroise(seed.value);
  }
}
