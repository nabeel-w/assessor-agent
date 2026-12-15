import { ApiKey } from "#src/api-key.ts";
import { ModelProvider } from "#src/constants.ts";
import { type AaError, aaError } from "#src/errors.ts";
import { KeyStoreEntryName, type KeyStorePort } from "#src/ports/key-store.ts";
import { andThen, err, mapErr, ok, type Result } from "#src/result.ts";
import { ApiKeySource } from "#src/schemas/model-provider.ts";

/** The process environment, or a stand-in for tests. */
export type Environment = Readonly<Record<string, string | undefined>>;

const NO_STORED_KEY = aaError(
  "USER_NOT_FOUND",
  "No API key is stored in the OS keychain for this provider",
);
const NO_ENV_KEY = aaError("USER_NOT_FOUND", "The named environment variable holds no API key");
const BAD_REQUEST = aaError("INTERNAL_UNEXPECTED", "The API key provider or source is invalid");

/**
 * The keychain entry that holds a provider's API key, such as `provider/openai`. The provider is
 * checked again because a cast can forge it.
 */
export function providerKeyEntryName(provider: ModelProvider): Result<KeyStoreEntryName> {
  const name = ModelProvider.safeParse(provider).success
    ? KeyStoreEntryName.safeParse(`provider/${provider}`)
    : undefined;
  return name?.success === true ? ok(name.data) : err(BAD_REQUEST);
}

/**
 * Headless Linux has no Secret Service, so the keychain error points to the other way a key can
 * be given (issue #93). The platform error stays the non-enumerable cause, for `aa doctor`.
 */
const withEnvHint = (error: AaError): AaError =>
  error.code === "INTERNAL_KEYCHAIN_UNAVAILABLE"
    ? aaError(
        error.code,
        "The OS keychain is not available; name an environment variable that holds the API key instead",
        error.cause,
      )
    : error;

/** Runs one keychain call on the provider's entry, with the env-variable hint on failure. */
async function onEntry<T>(
  provider: ModelProvider,
  call: (name: KeyStoreEntryName) => Promise<Result<T>>,
): Promise<Result<T>> {
  const name = providerKeyEntryName(provider);
  return name.ok ? mapErr(await call(name.value), withEnvHint) : name;
}

/** Stores a provider's API key in the OS keychain (`KeyStorePort`, the `Bun.secrets` adapter). */
export const storeApiKey = (
  keyStore: KeyStorePort,
  provider: ModelProvider,
  key: ApiKey,
): Promise<Result<void>> => onEntry(provider, (name) => keyStore.set(name, key.reveal()));

/** Removes a provider's API key from the OS keychain; true when there was one. */
export const deleteApiKey = (
  keyStore: KeyStorePort,
  provider: ModelProvider,
): Promise<Result<boolean>> => onEntry(provider, (name) => keyStore.delete(name));

async function readKeychain(
  keyStore: KeyStorePort,
  provider: ModelProvider,
): Promise<Result<ApiKey>> {
  const stored = await onEntry(provider, (name) => keyStore.get(name));
  return andThen(stored, (value) => (value === null ? err(NO_STORED_KEY) : ApiKey.from(value)));
}

function readEnvironment(env: Environment, variable: string): Result<ApiKey> {
  const value = Object.hasOwn(env, variable) ? env[variable] : undefined;
  return value === undefined || value === "" ? err(NO_ENV_KEY) : ApiKey.from(value);
}

/**
 * Finds a provider's API key from where the config says it is: the OS keychain entry for the
 * provider, or the environment variable named at run time (Amendment A1). `none` gives null.
 * The key is returned only as a redacted `ApiKey`; no error message ever holds it.
 */
export async function resolveApiKey(
  source: ApiKeySource,
  provider: ModelProvider,
  deps: { readonly keyStore: KeyStorePort; readonly env: Environment },
): Promise<Result<ApiKey | null>> {
  const checked = ApiKeySource.safeParse(source);
  if (!checked.success) return err(BAD_REQUEST);
  switch (checked.data.from) {
    case "none":
      return ok(null);
    case "keychain":
      return readKeychain(deps.keyStore, provider);
    case "env":
      return readEnvironment(deps.env, checked.data.variable);
  }
}
