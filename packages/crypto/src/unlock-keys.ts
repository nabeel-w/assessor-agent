import {
  type AaError,
  aaError,
  EngagementId,
  EngagementKeyWraps,
  err,
  fromThrowable,
  map,
  ok,
  type Result,
} from "@aa/core";
import { type AeadKey, importAeadKey } from "#src/aead.ts";
import { derivePassphraseKey } from "#src/argon2.ts";
import {
  BAD_ENGAGEMENT_ID,
  type KeyHierarchyDeps,
  type PassphraseKdf,
} from "#src/engagement-keys.ts";
import { type EngagementSession, openSession } from "#src/engagement-session.ts";
import { importRootKey } from "#src/kdf.ts";
import { importAndWipe, unwrapDataKey, type WrapKind } from "#src/key-wrap.ts";
import { kekEntryName } from "#src/keychain.ts";
import { parseRecoveryCode } from "#src/recovery-code.ts";

/** What the assessor unlocks with; any one wrap alone opens DK. */
export type UnlockSecret =
  | { readonly kind: "keychain" }
  | { readonly kind: "passphrase"; readonly passphrase: string }
  | { readonly kind: "recovery"; readonly code: string };

/**
 * One error for every wrong secret and every changed wrap, so a failure says nothing about which
 * part was wrong.
 */
const UNLOCK_FAILED = aaError(
  "SECURITY_DECRYPT_FAILED",
  "Unlock failed: wrong passphrase, recovery code or keychain key, or the wrapped key was changed",
);
const BAD_WRAPS = aaError("SECURITY_REFUSED", "The wrapped keys are malformed");
const NO_KEYCHAIN_WRAP = aaError("USER_NOT_FOUND", "The engagement has no keychain wrap");
const NO_KEYCHAIN_KEY = aaError("USER_NOT_FOUND", "The engagement key is not in this keychain");
const NO_RECOVERY_WRAP = aaError("USER_NOT_FOUND", "The engagement has no recovery key");

const decodeBase64 = fromThrowable(
  (text: string) => Uint8Array.fromBase64(text),
  () => UNLOCK_FAILED,
);

/** DK's bytes from one wrap under `key`. */
async function openWrap(
  key: Result<AeadKey>,
  wrapped: string,
  engagementId: EngagementId,
  kind: WrapKind,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  if (!key.ok) return key;
  const sealed = decodeBase64(wrapped);
  if (!sealed.ok) return sealed;
  const dataKey = await unwrapDataKey(key.value, sealed.value, engagementId, kind);
  return dataKey.ok ? dataKey : err(UNLOCK_FAILED);
}

/** The KEK from the keychain, as a key; its decoded bytes are zeroised. */
async function keychainKey(engagementId: EngagementId, deps: KeyHierarchyDeps) {
  const stored = await deps.keyStore.get(kekEntryName(engagementId));
  if (!stored.ok) return stored;
  if (stored.value === null) return err(NO_KEYCHAIN_KEY);
  const bytes = decodeBase64(stored.value);
  return bytes.ok ? importAndWipe(bytes.value, importAeadKey) : bytes;
}

/**
 * The passphrase path runs Argon2id exactly once whether the passphrase is right or wrong, and the
 * check is the AES-GCM tag, which is verified in constant time: a wrong passphrase costs the same
 * as a right one up to the tag check.
 */
async function unwrap(
  engagementId: EngagementId,
  wraps: EngagementKeyWraps,
  secret: UnlockSecret,
  deps: KeyHierarchyDeps,
  kdf: PassphraseKdf,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  switch (secret.kind) {
    case "passphrase": {
      const salt = decodeBase64(wraps.passphrase.salt);
      if (!salt.ok) return salt;
      const key = await kdf(secret.passphrase, salt.value, wraps.passphrase.argon2id);
      return openWrap(key, wraps.passphrase.sealed, engagementId, "passphrase");
    }
    case "recovery": {
      if (wraps.recovery === undefined) return err(NO_RECOVERY_WRAP);
      const bytes = parseRecoveryCode(secret.code);
      const key = bytes.ok ? await importAndWipe(bytes.value, importAeadKey) : bytes;
      return openWrap(key, wraps.recovery, engagementId, "recovery");
    }
    case "keychain": {
      if (wraps.keychain === undefined) return err(NO_KEYCHAIN_WRAP);
      const key = await keychainKey(engagementId, deps);
      return openWrap(key, wraps.keychain, engagementId, "keychain");
    }
  }
}

/** `unlockEngagementKeys` with the passphrase KDF given. Internal, for tests only. */
export async function unlockEngagementKeysWith(
  engagementId: EngagementId,
  wraps: EngagementKeyWraps,
  secret: UnlockSecret,
  deps: KeyHierarchyDeps,
  kdf: PassphraseKdf,
): Promise<Result<EngagementSession>> {
  if (!EngagementId.safeParse(engagementId).success) return err(BAD_ENGAGEMENT_ID);
  const parsed = EngagementKeyWraps.safeParse(wraps);
  if (!parsed.success) return err(BAD_WRAPS);
  const dataKey = await unwrap(engagementId, parsed.data, secret, deps, kdf);
  if (!dataKey.ok) return dataKey;
  const root = await importAndWipe(dataKey.value, importRootKey);
  return map(root, (key) => openSession(engagementId, key));
}

/**
 * Unlocks an engagement with one secret; a passphrase always goes through `derivePassphraseKey`.
 * `wraps` is parsed again (SECURITY_REFUSED when malformed), since `engagement.toml` may have
 * been edited. DK's bytes are zeroised as soon as they are imported as the session's
 * non-extractable root key. Only `deps.keyStore` is read from `deps`.
 */
export function unlockEngagementKeys(
  engagementId: EngagementId,
  wraps: EngagementKeyWraps,
  secret: UnlockSecret,
  deps: KeyHierarchyDeps,
): Promise<Result<EngagementSession>> {
  const keyStore = { keyStore: deps.keyStore };
  return unlockEngagementKeysWith(engagementId, wraps, secret, keyStore, derivePassphraseKey);
}

export type UnlockOutcome =
  | { readonly via: "keychain"; readonly session: EngagementSession }
  | {
      readonly via: "passphrase";
      readonly session: EngagementSession;
      /** Why the keychain did not unlock it, for a warning (headless, missing or stale KEK). */
      readonly keychainError: AaError;
    };

/** `unlockWithFallback` with the passphrase KDF given. Internal, for tests only. */
export async function unlockWithFallbackWith(
  engagementId: EngagementId,
  wraps: EngagementKeyWraps,
  askPassphrase: () => Promise<Result<string>>,
  deps: KeyHierarchyDeps,
  kdf: PassphraseKdf,
): Promise<Result<UnlockOutcome>> {
  const unlock = (secret: UnlockSecret) =>
    unlockEngagementKeysWith(engagementId, wraps, secret, deps, kdf);
  const viaKeychain = await unlock({ kind: "keychain" });
  if (viaKeychain.ok) return ok({ via: "keychain", session: viaKeychain.value });
  if (viaKeychain.error === BAD_ENGAGEMENT_ID || viaKeychain.error === BAD_WRAPS) {
    return viaKeychain;
  }
  const passphrase = await askPassphrase();
  if (!passphrase.ok) return passphrase;
  const secret = { kind: "passphrase", passphrase: passphrase.value } as const;
  const session = await unlock(secret);
  return map(session, (opened) => ({
    via: "passphrase",
    session: opened,
    keychainError: viaKeychain.error,
  }));
}

/**
 * `aa unlock`: the keychain first; when it cannot unlock (no keychain, no KEK wrap, a missing or
 * wrong KEK), the passphrase, asked for only then and always through `derivePassphraseKey`.
 * Errors that a passphrase cannot fix (a malformed id or wraps) are returned at once.
 */
export function unlockWithFallback(
  engagementId: EngagementId,
  wraps: EngagementKeyWraps,
  askPassphrase: () => Promise<Result<string>>,
  deps: KeyHierarchyDeps,
): Promise<Result<UnlockOutcome>> {
  const keyStore = { keyStore: deps.keyStore };
  return unlockWithFallbackWith(engagementId, wraps, askPassphrase, keyStore, derivePassphraseKey);
}
