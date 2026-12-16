import type { Environment } from "#src/api-key-lookup.ts";

/** The proxy variables Bun's `fetch` reads, each in upper and lower case (#66, requirement 2). */
const PROXY_VARIABLES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"] as const;
const NO_PROXY = "NO_PROXY";

/** The non-empty values of `name` and its lowercase twin. */
const valuesOf = (env: Environment, name: string): string[] =>
  [name, name.toLowerCase()]
    .map((key) => (Object.hasOwn(env, key) ? env[key] : undefined))
    .filter((value): value is string => value !== undefined && value.trim() !== "");

/** True when a `NO_PROXY` list exempts `address` exactly (or everything, with `*`). */
const exempts = (list: string, address: string): boolean =>
  list
    .split(",")
    .map((entry) => entry.trim())
    .some((entry) => entry === "*" || entry === address || entry === `[${address}]`);

/**
 * True when a proxy variable could carry a request for the local `address` off the machine. Bun's
 * `fetch` sends even `http://127.0.0.1` through `HTTP_PROXY` unless `NO_PROXY` names the host, and
 * offers no per-request bypass, so a local endpoint is refused while this holds. It fails closed:
 * any proxy variable counts, whatever the scheme, and only an exact entry for the address (or `*`)
 * in every `NO_PROXY` variable that is set exempts it.
 */
export function proxyApplies(address: string, env: Environment): boolean {
  if (PROXY_VARIABLES.every((name) => valuesOf(env, name).length === 0)) return false;
  const exemptions = valuesOf(env, NO_PROXY);
  return exemptions.length === 0 || !exemptions.every((list) => exempts(list, address));
}
