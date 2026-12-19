import type { AuditLog } from "@aa/audit";
import {
  type AaError,
  type ApiKey,
  aaError,
  err,
  isKeychainUnavailable,
  type KeyStorePort,
  type ModelEndpoint,
  type ModelRole,
  ok,
  type ProviderConfig,
  type Result,
} from "@aa/core";
import { deleteApiKey, readStoredApiKey, storeApiKey } from "@aa/llm";
import type { ModelChoice } from "#src/model/choice.ts";
import { checkConfig, type EngagementPolicy, hostedRoles, withRole } from "#src/model/config.ts";

/** A configuration that passed its checks, and the key typed for it, not yet stored. */
export interface PreparedConfig {
  readonly config: ProviderConfig;
  readonly choice: ModelChoice;
  /** The roles it sends to a hosted provider: warned of once it is recorded. */
  readonly hosted: readonly ModelRole[];
}

/**
 * `current` with `role` set to `choice`, checked at setup (Amendment A1): the hosted gate first,
 * so an OS, P, S or TS engagement is refused with exit 2 whatever was passed.
 */
export function prepareConfig(
  current: ProviderConfig,
  role: ModelRole,
  choice: ModelChoice,
  allowHosted: boolean,
  engagement: EngagementPolicy,
): Result<PreparedConfig> {
  const config = withRole(current, role, choice.endpoint, allowHosted);
  const checked = checkConfig(config, engagement);
  if (!checked.ok) return checked;
  return ok({ config, choice, hosted: hostedRoles(config) });
}

/**
 * The hosted-provider warning (Amendment A1), printed only once the configuration is recorded,
 * so a run that failed never warns of a choice it did not make (#122).
 */
export function warnHosted(prepared: PreparedConfig, warn: (line: string) => void): void {
  if (prepared.hosted.length === 0) return;
  warn(
    `aa: warning: hosted model provider for ${prepared.hosted.join(" and ")}: the evidence chunks sent go to that service over the internet; this choice is recorded in the audit log\n`,
  );
}

/** Puts the OS keychain back as it was before `recordConfig` stored a typed key. */
export type UndoKey = () => Promise<void>;
const NOTHING_TO_UNDO: UndoKey = () => Promise.resolve();

/** Headless Linux has no keychain to keep a typed key in: the key belongs in a variable. */
const keychainError = (error: AaError) =>
  err(
    isKeychainUnavailable(error)
      ? aaError(
          "INTERNAL_KEYCHAIN_UNAVAILABLE",
          "The OS keychain is not available here (headless Linux): keep the API key in an environment variable and name it with --key-env <VAR>",
          error,
        )
      : error,
  );

/** Stores `key` for `endpoint`, keeping what it replaced so the store can be undone. */
async function storeTypedKey(
  keyStore: KeyStorePort,
  endpoint: ModelEndpoint,
  key: ApiKey,
): Promise<Result<UndoKey>> {
  const before = await readStoredApiKey(keyStore, endpoint);
  if (!before.ok) return keychainError(before.error);
  const stored = await storeApiKey(keyStore, endpoint, key);
  if (!stored.ok) return keychainError(stored.error);
  const previous = before.value;
  return ok(async () => {
    await (previous === null
      ? deleteApiKey(keyStore, endpoint)
      : storeApiKey(keyStore, endpoint, previous));
  });
}

/**
 * Stores a typed key in the OS keychain, bound to its provider and endpoint origin, then records
 * the configuration as a `model.configured` audit entry, which is where it is kept (sealed). If
 * the entry cannot be written, the keychain is put back as it was (#122); otherwise the undo is
 * returned, for `aa init` to run if a later step fails. With no keychain here, the error says to
 * use an environment variable instead.
 */
export async function recordConfig(
  prepared: PreparedConfig,
  log: AuditLog,
  keyStore: KeyStorePort,
): Promise<Result<UndoKey>> {
  const { endpoint, typedKey } = prepared.choice;
  const undo =
    typedKey === null ? ok(NOTHING_TO_UNDO) : await storeTypedKey(keyStore, endpoint, typedKey);
  if (!undo.ok) return undo;
  const appended = await log.append("assessor", {
    action: "model.configured",
    payload: { config: prepared.config },
  });
  if (appended.ok) return undo;
  await undo.value();
  return appended;
}
