import {
  type AaError,
  ARGON2ID_PARAMS,
  type Argon2idParams,
  aaError,
  EngagementId,
  type EngagementKeyWraps,
  err,
  KEY_WRAPS_FORMAT_VERSION,
  type KeyStorePort,
  map,
  ok,
  type Result,
} from "@aa/core";
import { type AeadKey, importAeadKey } from "#src/aead.ts";
import { ARGON2_SALT_BYTES, derivePassphraseKey } from "#src/argon2.ts";
import { type EngagementSession, openSession } from "#src/engagement-session.ts";
import { importRootKey } from "#src/kdf.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { importAndWipe, wrapDataKey } from "#src/key-wrap.ts";
import { kekEntryName } from "#src/keychain.ts";
import { randomBytes } from "#src/random.ts";
import { formatRecoveryCode } from "#src/recovery-code.ts";
import { zeroise } from "#src/zeroise.ts";

/** Argon2id from passphrase to wrapping key; `derivePassphraseKey` unless a test injects one. */
export type PassphraseKdf = (
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  params: Argon2idParams,
) => Promise<Result<AeadKey>>;

export interface KeyHierarchyDeps {
  readonly keyStore: KeyStorePort;
  readonly passphraseKdf?: PassphraseKdf;
}

export const kdfOf = (deps: KeyHierarchyDeps): PassphraseKdf =>
  deps.passphraseKdf ?? derivePassphraseKey;

/** Shortest passphrase accepted for a new engagement, in Unicode code points after NFC. */
export const MIN_PASSPHRASE_LENGTH = 12;

export const BAD_ENGAGEMENT_ID = aaError("USER_INVALID_ARGUMENT", "Engagement id is invalid");
const SHORT_PASSPHRASE = aaError(
  "USER_INVALID_ARGUMENT",
  `Passphrase must have at least ${MIN_PASSPHRASE_LENGTH} characters`,
);

export interface NewEngagementKeysRequest {
  readonly engagementId: EngagementId;
  readonly passphrase: string;
  /** Make the optional recovery wrap; on unless set to false (the spec recommends it). */
  readonly recovery?: boolean;
}

export interface NewEngagementKeys {
  /** For `engagement.toml`. */
  readonly wraps: EngagementKeyWraps;
  /** Shown to the assessor once, never stored; absent when `recovery` was false. */
  readonly recoveryCode?: string;
  /** Why there is no keychain wrap (headless fallback); absent when the KEK is in the keychain. */
  readonly keychainError?: AaError;
  readonly session: EngagementSession;
}

async function recoveryWrap(dataKey: Uint8Array<ArrayBuffer>, engagementId: EngagementId) {
  const recoveryKey = randomBytes(KEY_BYTES);
  const code = formatRecoveryCode(recoveryKey);
  const key = await importAndWipe(recoveryKey, importAeadKey);
  if (!key.ok) return key;
  const wrapped = await wrapDataKey(key.value, dataKey, engagementId, "recovery");
  return map(wrapped, (sealed) => ({ code, sealed }));
}

/** A fresh KEK in the keychain and DK wrapped under it; any keychain failure is returned. */
async function keychainWrap(
  dataKey: Uint8Array<ArrayBuffer>,
  engagementId: EngagementId,
  keyStore: KeyStorePort,
): Promise<Result<string>> {
  const kek = randomBytes(KEY_BYTES);
  const stored = await keyStore.set(kekEntryName(engagementId), kek.toBase64());
  if (!stored.ok) {
    zeroise(kek);
    return stored;
  }
  const key = await importAndWipe(kek, importAeadKey);
  return key.ok ? wrapDataKey(key.value, dataKey, engagementId, "keychain") : key;
}

async function wrapNewDataKey(
  request: NewEngagementKeysRequest,
  deps: KeyHierarchyDeps,
  dataKey: Uint8Array<ArrayBuffer>,
): Promise<Result<NewEngagementKeys>> {
  const { engagementId } = request;
  const salt = randomBytes(ARGON2_SALT_BYTES);
  const passphraseKey = await kdfOf(deps)(request.passphrase, salt, ARGON2ID_PARAMS);
  if (!passphraseKey.ok) return passphraseKey;
  const passphrase = await wrapDataKey(passphraseKey.value, dataKey, engagementId, "passphrase");
  if (!passphrase.ok) return passphrase;
  const recovery =
    request.recovery === false ? undefined : await recoveryWrap(dataKey, engagementId);
  if (recovery && !recovery.ok) return recovery;
  const root = await importRootKey(dataKey);
  if (!root.ok) return root;
  const keychain = await keychainWrap(dataKey, engagementId, deps.keyStore);
  const wraps: EngagementKeyWraps = {
    formatVersion: KEY_WRAPS_FORMAT_VERSION,
    ...(keychain.ok ? { keychain: keychain.value } : {}),
    passphrase: {
      argon2id: { ...ARGON2ID_PARAMS },
      salt: salt.toBase64(),
      sealed: passphrase.value,
    },
    ...(recovery ? { recovery: recovery.value.sealed } : {}),
  };
  return ok({
    wraps,
    ...(recovery ? { recoveryCode: recovery.value.code } : {}),
    ...(keychain.ok ? {} : { keychainError: keychain.error }),
    session: openSession(engagementId, root.value),
  });
}

/**
 * Creates an engagement's data key (DK) and wraps it under the passphrase key (Argon2id at the
 * spec's cost), a recovery key and a keychain KEK (BUILD-SPEC, Key hierarchy). When the keychain
 * cannot be used (headless Linux), the KEK wrap is skipped and `keychainError` says why; the
 * passphrase wrap is always made, so a broken keychain never loses data. DK's bytes are zeroised
 * before this returns; the returned session holds DK only as a non-extractable key.
 */
export async function createEngagementKeys(
  request: NewEngagementKeysRequest,
  deps: KeyHierarchyDeps,
): Promise<Result<NewEngagementKeys>> {
  if (!EngagementId.safeParse(request.engagementId).success) return err(BAD_ENGAGEMENT_ID);
  if ([...request.passphrase.normalize("NFC")].length < MIN_PASSPHRASE_LENGTH) {
    return err(SHORT_PASSPHRASE);
  }
  const dataKey = randomBytes(KEY_BYTES);
  try {
    return await wrapNewDataKey(request, deps, dataKey);
  } finally {
    zeroise(dataKey);
  }
}
