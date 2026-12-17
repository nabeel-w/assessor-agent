import {
  AuditPublicKey,
  aaError,
  EngagementId,
  err,
  isKeychainUnavailable,
  type KeyStorePort,
  ok,
  type Result,
} from "@aa/core";
import { auditKeyPinEntryName } from "@aa/crypto";

/**
 * The audit public key pinned in the OS keychain at `aa init` (owner item 1 of #99): a copy
 * outside the data folder, so someone who can rewrite the folder (a log signed with a key of
 * their own, an edited `engagement.toml`) cannot change the key `aa audit verify` checks against.
 * Headless Linux has no keychain: there the key `aa init` printed is passed with `--public-key`.
 */

const MALFORMED_PIN = aaError(
  "SECURITY_REFUSED",
  "The audit key pinned in the keychain is not a public key",
);
const unreadablePin = (cause: unknown) =>
  aaError(
    "SECURITY_REFUSED",
    "The audit key pinned in the keychain could not be read, so nothing can be checked against it",
    cause,
  );
const BAD_PUBLIC_KEY = aaError(
  "USER_INVALID_ARGUMENT",
  "--public-key: expected a 32-byte Ed25519 public key in base64",
);

/** Help text of every `--public-key <base64>` option. */
export const PUBLIC_KEY_HELP =
  "the engagement's audit public key from a trusted copy (aa init printed it)";

/** Parses `--public-key <base64>`: undefined when not given, else a 32-byte Ed25519 public key. */
export function parsePublicKey(value: string | undefined): Result<Uint8Array | undefined> {
  if (value === undefined) return ok(undefined);
  return AuditPublicKey.safeParse(value).success
    ? ok(Uint8Array.fromBase64(value))
    : err(BAD_PUBLIC_KEY);
}

/** Pins the key; true when it was stored, false when there is no keychain. */
export async function pinAuditKey(
  keyStore: KeyStorePort,
  engagementId: EngagementId,
  publicKey: Uint8Array,
): Promise<Result<boolean>> {
  const stored = await keyStore.set(auditKeyPinEntryName(engagementId), publicKey.toBase64());
  if (stored.ok) return ok(true);
  return isKeychainUnavailable(stored.error) ? ok(false) : stored;
}

/**
 * The pinned key, or undefined when there is none to use: a malformed id (verify reports it), no
 * keychain, no entry, or a keychain that refused the read. Without a pin, verify can at best say
 * `consistent`, so a missing pin never makes a log pass. A pin that is not a key is refused.
 * With `failClosed` (a step that would act on what the pin vouches for, like finishing a destroy
 * with no secret), a read that fails for any reason but "no keychain here" is refused too.
 */
export async function readPinnedAuditKey(
  keyStore: KeyStorePort,
  engagementId: string,
  options: { readonly failClosed?: boolean } = {},
): Promise<Result<Uint8Array | undefined>> {
  const id = EngagementId.safeParse(engagementId);
  if (!id.success) return ok(undefined);
  const stored = await keyStore.get(auditKeyPinEntryName(id.data));
  if (!stored.ok) {
    const refuse = options.failClosed === true && !isKeychainUnavailable(stored.error);
    return refuse ? err(unreadablePin(stored.error)) : ok(undefined);
  }
  if (stored.value === null) return ok(undefined);
  if (!AuditPublicKey.safeParse(stored.value).success) return err(MALFORMED_PIN);
  return ok(Uint8Array.fromBase64(stored.value));
}
