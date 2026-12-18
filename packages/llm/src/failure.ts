import { type AaError, aaError, type ModelCallOutcome } from "@aa/core";
import { APIConnectionError, APIError } from "openai/core/error";
import type { CallMeter } from "#src/transport.ts";

/** Why one attempt failed, how the audit entry records it, and whether to try again. */
export interface CallFailure {
  readonly error: AaError;
  readonly outcome: ModelCallOutcome;
  readonly retryable: boolean;
}

export const failure = (error: AaError, outcome: ModelCallOutcome, retryable = false) => ({
  error,
  outcome,
  retryable,
});

export const CANCELLED = aaError("USER_CANCELLED", "The model call was cancelled");
const TIMED_OUT = aaError("INTERNAL_MODEL_UNAVAILABLE", "The model server did not answer in time");
const UNREACHABLE = aaError("INTERNAL_MODEL_UNAVAILABLE", "Could not connect to the model server");
export const REPLY_INVALID = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model server's reply was not in the expected form",
);
/** Why a structured reply was unusable, so a failed run says what to change. */
export const REPLY_CUT_OFF = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model reached its reply length limit before it finished the JSON reply; a reasoning model may have spent the limit on thinking",
);
export const REPLY_EMPTY = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model's reply had no text, even after one repair turn",
);
export const REPLY_OFF_SCHEMA = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The model's reply did not match the JSON schema, even after one repair turn",
);

/**
 * What an HTTP error status means, as hosted providers use it on their OpenAI-compatible
 * endpoints: 401 and 403 are a key the provider refused (the assessor fixes the key), 404 a model
 * or path it does not serve (the assessor fixes the model name), 429 a rate limit or spent quota,
 * and anything else the server's own failure. Only 5xx is retried (BUILD-SPEC).
 */
function httpError(status: number): AaError {
  if (status === 401 || status === 403) {
    return aaError(
      "USER_INVALID_ARGUMENT",
      `The model provider refused the API key (HTTP ${status}); check the key and its permissions`,
    );
  }
  if (status === 404) {
    return aaError(
      "USER_NOT_FOUND",
      "The model provider does not serve this model or path (HTTP 404); check the model name",
    );
  }
  if (status === 429) {
    return aaError(
      "INTERNAL_MODEL_UNAVAILABLE",
      "The model provider's rate limit or quota was reached (HTTP 429); try again later",
    );
  }
  return aaError("INTERNAL_MODEL_UNAVAILABLE", `The model server answered with HTTP ${status}`);
}

const httpFailure = (status: number): CallFailure =>
  failure(httpError(status), "http_error", status >= 500);

/** The signals one attempt watches: the caller's, and the attempt's own timeout. */
export interface AttemptSignals {
  readonly caller: AbortSignal | undefined;
  readonly timeout: AbortSignal;
}

/**
 * Classifies what an attempt threw. A refusal the transport recorded comes first, then the
 * caller's cancel and the timeout (neither retried: a slow model would only be asked again), then
 * the client's errors: connection errors and HTTP 5xx are retryable (BUILD-SPEC), other HTTP
 * statuses are not, and anything else is a reply we could not read.
 */
export function classify(thrown: unknown, meter: CallMeter, signals: AttemptSignals): CallFailure {
  if (meter.refusal !== undefined) return failure(meter.refusal, "refused");
  if (signals.caller?.aborted === true) return failure(CANCELLED, "cancelled");
  if (signals.timeout.aborted) return failure(TIMED_OUT, "timeout");
  if (thrown instanceof APIError && typeof thrown.status === "number") {
    return httpFailure(thrown.status);
  }
  if (thrown instanceof APIConnectionError) return failure(UNREACHABLE, "connection_error", true);
  return failure(REPLY_INVALID, "invalid_reply");
}
