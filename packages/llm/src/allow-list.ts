import { aaError, err, type ModelEndpoint, ok, parsePlainHttpUrl, type Result } from "@aa/core";
import type { Environment } from "#src/api-key-lookup.ts";
import { describeEndpoint } from "#src/endpoint-host.ts";
import { checkHostedEndpoint, type HostedPolicyContext } from "#src/hosted-policy.ts";
import { endpointIsPinnedBase } from "#src/provider-hosts.ts";
import { proxyApplies } from "#src/proxy-env.ts";

/** The engagement's choices that decide where its model calls may go. */
export interface EndpointPolicy extends HostedPolicyContext {
  /** `--insecure-lan` at `aa init` (audited there): plain http to a private or link-local host. */
  readonly insecureLan: boolean;
}

/**
 * Where one endpoint's requests may go: one origin (scheme, host and port) and the base path
 * under it. For a local endpoint the origin is the IP literal `describeEndpoint` gives, so the
 * configured name is never resolved.
 */
export interface AllowedEndpoint {
  readonly origin: string;
  /** The base URL with a trailing `/`; every request URL must start with it. */
  readonly base: string;
}

const refused = (message: string) => aaError("SECURITY_ENDPOINT_NOT_ALLOWED", message);
const WRONG_PROVIDER_HOST = refused(
  "This provider is served only from its registered https base URL; use openai-compatible for another host",
);
const LAN_NEEDS_TLS = refused(
  "Plain http to a LAN model server needs --insecure-lan at aa init; use https or a loopback address",
);
const KEY_IN_CLEAR = refused(
  "An API key is never sent over plain http to a LAN host, even with --insecure-lan; serve the endpoint over https",
);
const PROXIED = refused(
  "A proxy variable (HTTP_PROXY, HTTPS_PROXY or ALL_PROXY) would carry local model calls off the machine; unset it or add the endpoint's address to NO_PROXY",
);
const BAD_URL = refused("The model endpoint is not a plain http(s) URL");

function allowed(url: URL): AllowedEndpoint {
  const base = url.href.endsWith("/") ? url.href : `${url.href}/`;
  return { origin: url.origin, base };
}

/**
 * The endpoint allow-list (BUILD-SPEC, `packages/llm` contract; boundary 2), checked before every
 * model call. In order: Amendment A1's hosted-provider gate (NC only, `--allow-hosted`, https);
 * a fixed provider id only at its pinned base URL (`PROVIDER_REGISTRY`); TLS for any host that
 * is not loopback unless `--insecure-lan` was set, and never an API key over plain http off the machine (`carriesKey`);
 * and, for a local endpoint, no proxy variable that applies to it. All refusals exit with code 2.
 */
export function allowEndpoint(
  policy: EndpointPolicy,
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  env: Environment,
  carriesKey = false,
): Result<AllowedEndpoint> {
  const hosted = checkHostedEndpoint(policy, endpoint.baseUrl);
  if (!hosted.ok) return hosted;
  const url = parsePlainHttpUrl(endpoint.baseUrl);
  if (url === null) return err(BAD_URL);
  if (!endpointIsPinnedBase(endpoint.provider, url)) return err(WRONG_PROVIDER_HOST);
  const target = describeEndpoint(url.href);
  if (target.locality === "hosted") return ok(allowed(url));
  const plainLan = url.protocol === "http:" && target.locality !== "loopback";
  if (plainLan && policy.insecureLan !== true) return err(LAN_NEEDS_TLS);
  if (plainLan && carriesKey) return err(KEY_IN_CLEAR);
  if (proxyApplies(target.address, env)) return err(PROXIED);
  return ok(allowed(new URL(target.connectUrl)));
}

/** True when `requestUrl` is under the allowed endpoint: same origin, under its base path. */
export function isAllowedRequest(endpoint: AllowedEndpoint, requestUrl: string): boolean {
  const url = URL.parse(requestUrl);
  return (
    url !== null &&
    url.origin === endpoint.origin &&
    url.username === "" &&
    url.password === "" &&
    url.href.startsWith(endpoint.base)
  );
}
