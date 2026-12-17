import { z } from "zod";
import { type AaError, aaError } from "#src/errors.ts";
import { err, ok, type Result } from "#src/result.ts";

/**
 * The name of one secret under the app's keychain service: lowercase words joined by `/`, `.`,
 * `_` or `-`, such as `engagement/<id>/kek` or `provider/<id>/<base32 of the endpoint origin>`
 * (Amendment A1). Never free text. Up to 512 characters, so an API key's entry can carry the
 * encoded origin of any DNS name (253 characters) with a port.
 */
export const KeyStoreEntryName = z
  .string()
  .regex(/^[a-z0-9]+(?:[._/-][a-z0-9]+)*$/)
  .max(512)
  .brand<"KeyStoreEntryName">();
export type KeyStoreEntryName = z.infer<typeof KeyStoreEntryName>;

/**
 * Named secrets in the OS keychain (BUILD-SPEC, Ports and adapters). The engagement KEK and, under
 * Amendment A1, hosted-provider API keys are stored through it. The `Bun.secrets` adapter lives in
 * `@aa/crypto`; `memoryKeyStore` is the test double. When the keychain cannot be reached (headless
 * Linux has no Secret Service), every call returns INTERNAL_KEYCHAIN_UNAVAILABLE.
 */
export interface KeyStorePort {
  /** The secret stored under `name`, or null when there is none. */
  get(name: KeyStoreEntryName): Promise<Result<string | null>>;
  /** Stores or replaces the secret. An empty value is refused: it is not a secret. */
  set(name: KeyStoreEntryName, value: string): Promise<Result<void>>;
  /** True when a secret was removed, false when there was none. */
  delete(name: KeyStoreEntryName): Promise<Result<boolean>>;
}

const BAD_NAME = aaError("INTERNAL_UNEXPECTED", "Keychain entry name is invalid");
const EMPTY_VALUE = aaError("USER_INVALID_ARGUMENT", "A stored secret must not be empty");

/** The keychain could not be reached. `cause` keeps the platform error for `aa doctor`. */
export const keychainUnavailable = (cause?: unknown) =>
  aaError("INTERNAL_KEYCHAIN_UNAVAILABLE", "The OS keychain is not available", cause);

/** True when an error only says there is no keychain here (headless Linux), not that it failed. */
export const isKeychainUnavailable = (error: AaError): boolean =>
  error.code === "INTERNAL_KEYCHAIN_UNAVAILABLE";

/** Checks a name (a cast can forge the brand) and, for `set`, the value; every adapter calls it. */
export function checkKeyStoreEntry(name: string, value?: string): Result<void> {
  if (!KeyStoreEntryName.safeParse(name).success) return err(BAD_NAME);
  return value === "" ? err(EMPTY_VALUE) : ok(undefined);
}

/** An in-memory keychain for tests; `available: false` behaves like headless Linux. */
export function memoryKeyStore(options: { readonly available?: boolean } = {}): KeyStorePort {
  const entries = new Map<string, string>();
  const run = async <T>(check: Result<void>, action: () => T): Promise<Result<T>> => {
    if (!check.ok) return check;
    return options.available === false ? err(keychainUnavailable()) : ok(action());
  };
  return {
    get: (name) => run(checkKeyStoreEntry(name), () => entries.get(name) ?? null),
    set: (name, value) => run(checkKeyStoreEntry(name, value), () => void entries.set(name, value)),
    delete: (name) => run(checkKeyStoreEntry(name), () => entries.delete(name)),
  };
}
