import {
  type ApiKey,
  type AuditEvent,
  err,
  type LlmAuditSink,
  type LlmCallContext,
  type ModelCallOutcome,
  type ModelEndpoint,
  ok,
  parsePlainHttpUrl,
  type Result,
} from "@aa/core";
import { OpenAI } from "openai/client";
import { type AllowedEndpoint, allowEndpoint, type EndpointPolicy } from "#src/allow-list.ts";
import type { Environment } from "#src/api-key-lookup.ts";
import { type CallFailure, classify, failure } from "#src/failure.ts";
import type { Limiter } from "#src/limiter.ts";
import { type CallMeter, guardedFetch, newMeter } from "#src/transport.ts";
import type { ServerReport } from "#src/wire.ts";

/** Our own retry (BUILD-SPEC): 3 tries with full jitter, for connection errors and 5xx only. */
export interface RetryPolicy {
  readonly tries: number;
  readonly baseDelayMs: number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly random: () => number;
}

export const DEFAULT_RETRY: RetryPolicy = {
  tries: 3,
  baseDelayMs: 500,
  sleep: (ms) => Bun.sleep(ms),
  random: Math.random,
};

/** Each attempt's limit, the whole stream included; a local model can be slow, so it is long. */
export const DEFAULT_TIMEOUT_MS = 120_000;

/** Everything a call needs, fixed when the client is made. */
export interface CallSettings {
  readonly endpoint: ModelEndpoint;
  readonly apiKey: ApiKey | null;
  readonly policy: EndpointPolicy;
  readonly audit: LlmAuditSink;
  readonly env: Environment;
  readonly timeoutMs: number;
  readonly retry: RetryPolicy;
  readonly limiter: Limiter;
}

/** One model call as its audit entry describes it. */
export interface CallSpec {
  readonly operation: "chat" | "stream";
  readonly repair: boolean;
  readonly context: LlmCallContext | undefined;
  readonly signal: AbortSignal | undefined;
}

/** What a successful attempt learnt: the server's report and, for structured output, its verdict. */
export interface Observed {
  readonly report: ServerReport;
  readonly outcome: Extract<ModelCallOutcome, "ok" | "invalid_reply">;
}

/** Set once a stream has handed text to the caller: from then on a failure is not retried. */
export interface Progress {
  emitted: boolean;
}

export type Attempt<T> = (client: OpenAI, signal: AbortSignal, progress: Progress) => Promise<T>;

interface Settled<T> {
  readonly result: Result<T, CallFailure>;
  readonly attempts: number;
}

/** The key the openai client is given. It is never sent: the transport sets the real header. */
const CLIENT_KEY = "set-by-transport";
const silent = () => undefined;
const SILENT_LOGGER = { error: silent, warn: silent, info: silent, debug: silent };

/**
 * The openai client for one call: chat completions only, its own retries off, every option it
 * would otherwise read from the environment (`OPENAI_*`) given, its logging off (it would print
 * requests), and the guarded transport as its `fetch`.
 */
const openaiClient = (allowed: AllowedEndpoint, settings: CallSettings, meter: CallMeter) =>
  new OpenAI({
    apiKey: CLIENT_KEY,
    adminAPIKey: null,
    organization: null,
    project: null,
    webhookSecret: null,
    baseURL: allowed.base,
    maxRetries: 0,
    timeout: settings.timeoutMs,
    fetch: guardedFetch(allowed, settings.apiKey, meter),
    logLevel: "off",
    logger: SILENT_LOGGER,
  });

async function once<T>(
  client: OpenAI,
  settings: CallSettings,
  caller: AbortSignal | undefined,
  meter: CallMeter,
  attempt: Attempt<T>,
): Promise<Result<T, CallFailure>> {
  const timeout = AbortSignal.timeout(settings.timeoutMs);
  const signal = caller === undefined ? timeout : AbortSignal.any([caller, timeout]);
  const progress: Progress = { emitted: false };
  try {
    return ok(await attempt(client, signal, progress));
  } catch (thrown) {
    const failed = classify(thrown, meter, { caller, timeout });
    return err(progress.emitted ? { ...failed, retryable: false } : failed);
  }
}

async function attemptAll<T>(
  settings: CallSettings,
  spec: CallSpec,
  meter: CallMeter,
  attempt: Attempt<T>,
): Promise<Settled<T>> {
  const allowed = allowEndpoint(settings.policy, settings.endpoint, settings.env);
  if (!allowed.ok) return { result: err(failure(allowed.error, "refused")), attempts: 0 };
  const client = openaiClient(allowed.value, settings, meter);
  const { tries, baseDelayMs, sleep, random } = settings.retry;
  for (let attempts = 1; ; attempts += 1) {
    const result = await once(client, settings, spec.signal, meter, attempt);
    const again = !result.ok && result.error.retryable && attempts < tries && !spec.signal?.aborted;
    if (!again) return { result, attempts };
    await sleep(random() * baseDelayMs * 2 ** (attempts - 1));
  }
}

const NOTHING_REPORTED: ServerReport = {
  serverModel: null,
  serverVersion: null,
  promptTokens: null,
  completionTokens: null,
};

function callEvent<T extends Observed>(
  settings: CallSettings,
  spec: CallSpec,
  meter: CallMeter,
  settled: Settled<T>,
  durationMs: number,
): AuditEvent {
  const { endpoint } = settings;
  const { result } = settled;
  return {
    action: "model.called",
    payload: {
      role: "chat",
      operation: spec.operation,
      provider: endpoint.provider,
      host: parsePlainHttpUrl(endpoint.baseUrl)?.host ?? "invalid",
      model: endpoint.model,
      ...(result.ok ? result.value.report : NOTHING_REPORTED),
      promptVersion: spec.context?.promptVersion ?? null,
      chunkIds: [...(spec.context?.chunkIds ?? [])],
      repair: spec.repair,
      attempts: settled.attempts,
      requestBytes: meter.requestBytes,
      responseBytes: meter.responseBytes,
      durationMs,
      outcome: result.ok ? result.value.outcome : result.error.outcome,
    },
  };
}

/**
 * Runs one model call: the allow-list, then up to `tries` attempts, then its audit entry (by
 * size, chunk ids and token counts, never content). The entry is written whatever the outcome,
 * refusals included, and a failed append fails the call, so no reply is used unaudited. Calls
 * wait their turn in the limiter (SR-9).
 */
export function runCall<T extends Observed>(
  settings: CallSettings,
  spec: CallSpec,
  attempt: Attempt<T>,
): Promise<Result<T>> {
  return settings.limiter.run(async () => {
    const started = performance.now();
    const meter = newMeter();
    const settled = await attemptAll(settings, spec, meter, attempt);
    const durationMs = Math.round(performance.now() - started);
    const recorded = await settings.audit(callEvent(settings, spec, meter, settled, durationMs));
    if (!recorded.ok) return recorded;
    return settled.result.ok ? ok(settled.result.value) : err(settled.result.error.error);
  });
}
