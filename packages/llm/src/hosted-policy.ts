import {
  aaError,
  type Classification,
  err,
  ModelRole,
  ok,
  ProviderConfig,
  parsePlainHttpUrl,
  type Result,
} from "@aa/core";
import { isHostedEndpoint } from "#src/endpoint-host.ts";

/** What the hosted policy needs to know about the engagement and the `--allow-hosted` choice. */
export interface HostedPolicyContext {
  readonly classification: Classification;
  readonly allowHosted: boolean;
}

/** The only classification a hosted provider may serve; the synthetic pack runs as NC. */
const HOSTED_CLASSIFICATION: Classification = "NC";

const CLASSIFIED_REFUSED = aaError(
  "SECURITY_HOSTED_PROVIDER_REFUSED",
  "Hosted model providers are refused for OS, P, S and TS engagements",
);
const NOT_ALLOWED = aaError(
  "SECURITY_HOSTED_PROVIDER_REFUSED",
  "A hosted model provider needs --allow-hosted",
);
const BAD_ENDPOINT = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "The model endpoint must be an http(s) URL with no user name, password, query or fragment",
);
const BAD_CONFIG = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "The model provider config is invalid: it needs a chat and an embeddings endpoint",
);
const NOT_HTTPS = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "A hosted model provider must be reached over https",
);

/**
 * The Amendment A1 hosted-provider gate for one endpoint, called at setup and again before every
 * model call. A local endpoint (loopback, private or link-local host) always passes this gate. A
 * hosted one passes only for an NC engagement, with `--allow-hosted`, over https; otherwise the
 * error exits with code 2. Fails closed: a URL `ModelEndpointUrl` would refuse, any
 * classification other than NC and any `allowHosted` other than `true` are refused.
 *
 * `ok` means only "not refused as hosted"; it is not the whole endpoint allow-list. Plain http to
 * a private or link-local address still needs P5-T1's `--insecure-lan` gate, and the adapter
 * (A1-T2) must connect to `describeEndpoint`'s literal address with no proxy.
 */
export function checkHostedEndpoint(context: HostedPolicyContext, baseUrl: string): Result<void> {
  const url = parsePlainHttpUrl(baseUrl);
  if (url === null) return err(BAD_ENDPOINT);
  if (!isHostedEndpoint(url.href)) return ok(undefined);
  if (context.classification !== HOSTED_CLASSIFICATION) return err(CLASSIFIED_REFUSED);
  if (context.allowHosted !== true) return err(NOT_ALLOWED);
  return url.protocol === "https:" ? ok(undefined) : err(NOT_HTTPS);
}

/**
 * The gate for a whole provider config: both the chat and the embeddings endpoint. A config that
 * does not parse (a role missing, through a cast) is refused as a `Result`, never thrown.
 */
export function checkHostedPolicy(
  classification: Classification,
  config: ProviderConfig,
): Result<void> {
  const parsed = ProviderConfig.safeParse(config);
  if (!parsed.success) return err(BAD_CONFIG);
  const context = { classification, allowHosted: parsed.data.allowHosted };
  for (const role of ModelRole.options) {
    const checked = checkHostedEndpoint(context, parsed.data[role].baseUrl);
    if (!checked.ok) return checked;
  }
  return ok(undefined);
}
