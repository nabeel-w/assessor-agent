import type { AuditLog } from "@aa/audit";
import {
  aaError,
  err,
  isKeychainUnavailable,
  type KeyStorePort,
  type ModelRole,
  ok,
  type ProviderConfig,
  type Result,
} from "@aa/core";
import { storeApiKey } from "@aa/llm";
import type { ModelChoice } from "#src/model/choice.ts";
import { checkConfig, type EngagementPolicy, hostedRoles, withRole } from "#src/model/config.ts";

/** A configuration that passed its checks, and the key typed for it, not yet stored. */
export interface PreparedConfig {
  readonly config: ProviderConfig;
  readonly choice: ModelChoice;
}

const hostedWarning = (roles: readonly ModelRole[]) =>
  `aa: warning: hosted model provider for ${roles.join(" and ")}: the evidence chunks sent go to that service over the internet; this choice is recorded in the audit log\n`;

/**
 * `current` with `role` set to `choice`, checked at setup (Amendment A1): the hosted gate first,
 * so an OS, P, S or TS engagement is refused with exit 2 whatever was passed. A configuration
 * with a hosted endpoint prints a warning.
 */
export function prepareConfig(
  current: ProviderConfig,
  role: ModelRole,
  choice: ModelChoice,
  allowHosted: boolean,
  engagement: EngagementPolicy,
  warn: (line: string) => void,
): Result<PreparedConfig> {
  const config = withRole(current, role, choice.endpoint, allowHosted);
  const checked = checkConfig(config, engagement);
  if (!checked.ok) return checked;
  const hosted = hostedRoles(config);
  if (hosted.length > 0) warn(hostedWarning(hosted));
  return ok({ config, choice });
}

/** Headless Linux has no keychain to keep a typed key in: the key belongs in a variable. */
const useKeyEnv = (cause: unknown) =>
  aaError(
    "INTERNAL_KEYCHAIN_UNAVAILABLE",
    "The OS keychain is not available here (headless Linux): keep the API key in an environment variable and name it with --key-env <VAR>",
    cause,
  );

/**
 * Stores a typed key in the OS keychain, bound to its provider and endpoint origin, then records
 * the configuration as a `model.configured` audit entry, which is where it is kept (sealed). With
 * no keychain here, the error says to use an environment variable instead.
 */
export async function recordConfig(
  prepared: PreparedConfig,
  log: AuditLog,
  keyStore: KeyStorePort,
): Promise<Result<void>> {
  const { endpoint, typedKey } = prepared.choice;
  if (typedKey !== null) {
    const stored = await storeApiKey(keyStore, endpoint, typedKey);
    if (!stored.ok) {
      return isKeychainUnavailable(stored.error) ? err(useKeyEnv(stored.error)) : stored;
    }
  }
  const appended = await log.append("assessor", {
    action: "model.configured",
    payload: { config: prepared.config },
  });
  return appended.ok ? ok(undefined) : appended;
}
