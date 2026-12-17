import { type AaError, aaError, err, type ModelEndpoint, ok, type Result } from "@aa/core";
import { allowEndpoint, type EndpointPolicy } from "#src/allow-list.ts";
import type { Environment } from "#src/api-key-lookup.ts";
import { providerProfile } from "#src/provider-registry.ts";
import { guardedFetch, newMeter } from "#src/transport.ts";

/** How long `aa doctor` waits for the model server to answer. */
export const PROBE_TIMEOUT_MS = 5_000;

/** What one probe of a model endpoint found: whether TLS was used, and the HTTP status. */
export interface EndpointProbe {
  readonly tls: boolean;
  readonly status: number;
}

/** The certificate checks Bun's TLS reports by code; each means the server's certificate failed. */
const CERTIFICATE_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_UNTRUSTED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

const CERTIFICATE_REFUSED = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "The model server's TLS certificate was refused (expired, self-signed or for another name)",
);
const TIMED_OUT = aaError("INTERNAL_MODEL_UNAVAILABLE", "The model server did not answer in time");
const UNREACHABLE = aaError("INTERNAL_MODEL_UNAVAILABLE", "Could not connect to the model server");

const codeOf = (thrown: unknown): unknown =>
  typeof thrown === "object" && thrown !== null && "code" in thrown ? thrown.code : undefined;

/** Why a probe's request threw: a certificate refusal, the timeout, or no connection. */
export function probeFailure(thrown: unknown, timedOut: boolean): AaError {
  const code = codeOf(thrown);
  if (typeof code === "string" && CERTIFICATE_CODES.has(code)) return CERTIFICATE_REFUSED;
  return timedOut ? TIMED_OUT : UNREACHABLE;
}

export interface ProbeOptions {
  readonly policy: EndpointPolicy;
  readonly env: Environment;
  readonly timeoutMs?: number;
}

/**
 * `aa doctor`'s endpoint check: one `GET models` under the endpoint, with no API key and no
 * evidence, through the same allow-list and transport as every model call (redirects refused,
 * certificates always checked). Any HTTP answer, a 401 included, shows the server is reachable and,
 * over https, that its certificate is valid.
 */
export async function probeEndpoint(
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  options: ProbeOptions,
): Promise<Result<EndpointProbe>> {
  const allowed = allowEndpoint(options.policy, endpoint, options.env);
  if (!allowed.ok) return allowed;
  const meter = newMeter();
  const request = guardedFetch(allowed.value, null, providerProfile(endpoint.provider).auth, meter);
  const timeout = AbortSignal.timeout(options.timeoutMs ?? PROBE_TIMEOUT_MS);
  try {
    const response = await request(`${allowed.value.base}models`, { signal: timeout });
    await response.body?.cancel();
    return ok({ tls: allowed.value.origin.startsWith("https:"), status: response.status });
  } catch (thrown) {
    return err(meter.refusal ?? probeFailure(thrown, timeout.aborted));
  }
}
