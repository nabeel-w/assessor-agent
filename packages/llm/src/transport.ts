import { type AaError, type ApiKey, aaError } from "@aa/core";
import { type AllowedEndpoint, isAllowedRequest } from "#src/allow-list.ts";
import { type AuthStyle, authHeaders } from "#src/provider-registry.ts";

/** The most a reply may carry (SR-9 resource limit); a longer body is cut off and refused. */
export const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

/** The `fetch` shape the openai client takes. */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** One call's measurements, written by the transport, read for its audit entry. */
export interface CallMeter {
  requestBytes: number;
  /** Every reply's bytes in the call, retries included; the size cap applies to each reply. */
  responseBytes: number;
  /** Set when the transport refused a request; it wins over whatever the client threw. */
  refusal: AaError | undefined;
}

export const newMeter = (): CallMeter => ({
  requestBytes: 0,
  responseBytes: 0,
  refusal: undefined,
});

const OTHER_URL = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "A model request went to a URL outside the configured endpoint",
);
const REDIRECTED = aaError(
  "SECURITY_ENDPOINT_NOT_ALLOWED",
  "The model server answered with a redirect",
);
const TOO_LARGE = aaError("SECURITY_LIMIT_EXCEEDED", "The model reply is larger than the limit");
const NOT_TEXT_BODY = aaError("INTERNAL_UNEXPECTED", "A model request body was not JSON text");

/**
 * Only these request headers leave the machine, with the auth style's own; the client's (such as
 * `x-stainless-*` and custom headers set from the environment) never do.
 */
const FORWARDED_HEADERS = ["accept", "content-type"] as const;

const encoder = new TextEncoder();

function refuse(meter: CallMeter, error: AaError): never {
  meter.refusal = error;
  throw new Error(error.message);
}

/** The reply body, counted into the meter and cut off once this reply passes `MAX_RESPONSE_BYTES`. */
function metered(response: Response, meter: CallMeter): Response {
  if (response.body === null) return response;
  let received = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      meter.responseBytes += chunk.byteLength;
      if (received > MAX_RESPONSE_BYTES) {
        meter.refusal = TOO_LARGE;
        controller.error(new Error(TOO_LARGE.message));
        return;
      }
      controller.enqueue(chunk);
    },
  });
  const { status, statusText, headers } = response;
  return new Response(response.body.pipeThrough(counter), { status, statusText, headers });
}

/**
 * The `fetch` the openai client is given: the last check before bytes leave. Every request must
 * be under the allowed endpoint; only allow-listed headers and the API key, in the provider's
 * `auth` style, go out (the key is revealed here and nowhere else); redirects are refused, never
 * followed; certificates are always checked, whatever `NODE_TLS_REJECT_UNAUTHORIZED` says; and
 * the bytes each way are counted. A refusal is recorded in the meter, then thrown, so the call
 * reports it.
 */
export function guardedFetch(
  endpoint: AllowedEndpoint,
  apiKey: ApiKey | null,
  auth: AuthStyle,
  meter: CallMeter,
): FetchLike {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!isAllowedRequest(endpoint, url)) refuse(meter, OTHER_URL);
    const body = init?.body ?? null;
    if (body !== null && typeof body !== "string") refuse(meter, NOT_TEXT_BODY);
    const given = new Headers(init?.headers);
    const headers = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = given.get(name);
      if (value !== null) headers.set(name, value);
    }
    if (apiKey !== null) {
      for (const [name, value] of Object.entries(authHeaders(auth, apiKey.reveal()))) {
        headers.set(name, value);
      }
    }
    meter.requestBytes += body === null ? 0 : encoder.encode(body).byteLength;
    const response = await fetch(url, {
      method: init?.method ?? "GET",
      headers,
      body,
      signal: init?.signal ?? null,
      redirect: "manual",
      tls: { rejectUnauthorized: true },
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      refuse(meter, REDIRECTED);
    }
    return metered(response, meter);
  };
}
