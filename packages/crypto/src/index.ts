/**
 * @aa/crypto: the crypto primitives of BUILD-SPEC, Data security (P1-T1). Keys are opaque,
 * non-extractable `CryptoKey`s behind branded types; failures come back as `Result`.
 * Internal building blocks (raw AES-GCM with a chosen nonce, raw HKDF and raw Argon2id) are not
 * exported, so product code cannot bypass nonces, labels or the Argon2id cost floor.
 */
export { type AssociatedData, type ColumnContext, columnAssociatedData } from "#src/ad.ts";
export { type AeadKey, importAeadKey, open, SEALED_VERSION, seal } from "#src/aead.ts";
export { ARGON2_SALT_BYTES, derivePassphraseKey } from "#src/argon2.ts";
export { constantTimeEqual } from "#src/compare.ts";
export {
  createEngagementKeys,
  type KeyHierarchyDeps,
  MIN_PASSPHRASE_LENGTH,
  type NewEngagementKeys,
  type NewEngagementKeysRequest,
  type PassphraseKdf,
} from "#src/engagement-keys.ts";
export type { EngagementSession } from "#src/engagement-session.ts";
export {
  aeadKeyLabel,
  deriveAeadKey,
  type HkdfLabel,
  importRootKey,
  type RootKey,
} from "#src/kdf.ts";
export { KEY_BYTES } from "#src/key-material.ts";
export { bunKeyStore, KEYCHAIN_SERVICE, kekEntryName, type SecretsApi } from "#src/keychain.ts";
export { randomBytes } from "#src/random.ts";
export {
  generateSigningKeyPair,
  importSigningKey,
  importVerifyKey,
  SIGNATURE_BYTES,
  type SigningKey,
  type SigningKeyMaterial,
  sign,
  type VerifyKey,
  verify,
} from "#src/sign.ts";
export {
  type UnlockOutcome,
  type UnlockSecret,
  unlockEngagementKeys,
  unlockWithFallback,
} from "#src/unlock-keys.ts";
export { zeroise } from "#src/zeroise.ts";
