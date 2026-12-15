import {
  checkKeyStoreEntry,
  type EngagementId,
  fromPromise,
  KeyStoreEntryName,
  type KeyStorePort,
  keychainUnavailable,
  type Result,
} from "@aa/core";

/** The keychain service every `aa` secret is stored under. */
export const KEYCHAIN_SERVICE = "com.assessor-agent";

/** The part of `Bun.secrets` the adapter uses; tests pass a fake so they never reach the OS. */
export type SecretsApi = Pick<typeof Bun.secrets, "get" | "set" | "delete">;

/**
 * Settles one keychain call. Every platform failure (no libsecret on headless Linux, a locked or
 * refused keychain) becomes INTERNAL_KEYCHAIN_UNAVAILABLE, with the platform error kept as the
 * non-enumerable cause, so `aa doctor` can tell the cases apart (P0-T5).
 */
async function call<T>(check: Result<void>, action: () => Promise<T>): Promise<Result<T>> {
  if (!check.ok) return check;
  return fromPromise(Promise.resolve().then(action), keychainUnavailable);
}

/**
 * The OS keychain through `Bun.secrets`: Keychain on macOS, Credential Manager on Windows
 * (`persist: "local"`, so a secret never roams to other machines; Platform matrix), libsecret on
 * Linux desktops. Wired only in `apps/cli`; everything else takes a `KeyStorePort`.
 */
export function bunKeyStore(
  service: string = KEYCHAIN_SERVICE,
  secrets: SecretsApi = Bun.secrets,
): KeyStorePort {
  return {
    get: (name) => call(checkKeyStoreEntry(name), () => secrets.get({ service, name })),
    set: (name, value) =>
      call(checkKeyStoreEntry(name, value), () =>
        secrets.set({ service, name, value, persist: "local" }),
      ),
    delete: (name) => call(checkKeyStoreEntry(name), () => secrets.delete({ service, name })),
  };
}

/** The keychain entry that holds an engagement's KEK. */
export const kekEntryName = (engagementId: EngagementId): KeyStoreEntryName =>
  KeyStoreEntryName.parse(`engagement/${engagementId}/kek`);
