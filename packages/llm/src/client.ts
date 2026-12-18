import {
  type ApiKey,
  aaError,
  type ChatReply,
  type ChatRequest,
  type EmbedReply,
  type EmbedRequest,
  err,
  fromThrowable,
  type LlmAuditSink,
  type LlmMessage,
  type LlmPort,
  type LlmStreamEvent,
  MAX_MODEL_CALL_ATTEMPTS,
  ModelEndpoint,
  type ModelRole,
  ok,
  parseJson,
  type Result,
  type StreamRequest,
  type StructuredChatReply,
  type StructuredChatRequest,
} from "@aa/core";
import { z } from "zod";
import type { EndpointPolicy } from "#src/allow-list.ts";
import type { Environment } from "#src/api-key-lookup.ts";
import {
  type CallSettings,
  type CallSpec,
  DEFAULT_RETRY,
  DEFAULT_TIMEOUT_MS,
  fixContext,
  type Observed,
  type RetryPolicy,
  runCall,
} from "#src/call.ts";
import { checkEmbedRequest, embedAttempt } from "#src/embed.ts";
import { REPLY_CUT_OFF, REPLY_EMPTY, REPLY_INVALID, REPLY_OFF_SCHEMA } from "#src/failure.ts";
import { createLimiter } from "#src/limiter.ts";
import { checkEmbeddingsProvider, providerProfile } from "#src/provider-registry.ts";
import { streamAttempt } from "#src/stream.ts";
import { unfenced } from "#src/structured.ts";
import { chatParams, chatReply, serverReport, WireReply } from "#src/wire.ts";

export interface LlmClientOptions {
  /** The endpoint of `role` from the engagement's `ProviderConfig`. */
  readonly endpoint: ModelEndpoint;
  /** Which configured model `endpoint` is, as audited; `chat` by default. */
  readonly role?: ModelRole;
  /** Its key, from `resolveApiKey`, or null for a server that needs none. */
  readonly apiKey: ApiKey | null;
  readonly policy: EndpointPolicy;
  readonly audit: LlmAuditSink;
  /** Read for proxy variables before every call; the process environment by default. */
  readonly env?: Environment;
  readonly timeoutMs?: number;
  /** Model requests at once (`--parallel N`); 1 by default. */
  readonly parallel?: number;
  readonly retry?: RetryPolicy;
}

interface Completion extends Observed {
  readonly reply: ChatReply;
  readonly output: unknown;
  /** Why the content did not parse with the schema, for the repair turn; null when it did. */
  readonly issue: string | null;
}

const UNREPRESENTABLE = aaError(
  "INTERNAL_UNEXPECTED",
  "A tool or output schema cannot be written as JSON Schema",
);

/** The content parsed with `schema`, or the issue to send back in the repair turn. */
function checkOutput(schema: z.ZodType | undefined, content: string | null) {
  if (schema === undefined) return { output: undefined, issue: null };
  const parsed = parseJson(schema, unfenced(content ?? ""), (cause) =>
    aaError(REPLY_INVALID.code, "", cause),
  );
  if (parsed.ok) return { output: parsed.value, issue: null };
  const cause = parsed.error.cause;
  return {
    output: undefined,
    issue: cause instanceof z.ZodError ? z.prettifyError(cause) : "The reply was not JSON.",
  };
}

const BAD_TRIES = aaError(
  "USER_INVALID_ARGUMENT",
  `A model call is tried 1 to ${MAX_MODEL_CALL_ATTEMPTS} times`,
);
/** The longest timer the runtime keeps (2^31 - 1 ms, about 24.8 days). */
const MAX_TIMEOUT_MS = 2_147_483_647;
const BAD_TIMEOUT = aaError(
  "USER_INVALID_ARGUMENT",
  "A model call timeout is a whole number of ms from 1 to 2147483647",
);

const BAD_ENDPOINT = aaError(
  "USER_INVALID_ARGUMENT",
  "The model endpoint is not a valid provider, base URL, model name and key source",
);

/** A frozen, checked copy of the caller's endpoint (review N13), or null when it does not parse. */
function frozenEndpoint(endpoint: ModelEndpoint): Readonly<ModelEndpoint> | null {
  const parsed = ModelEndpoint.safeParse(endpoint);
  if (!parsed.success) return null;
  Object.freeze(parsed.data.apiKey);
  return Object.freeze(parsed.data);
}

const isIntIn = (value: number, min: number, max: number) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

/** Why a structured reply that did not parse is unusable. */
function unusable(reply: ChatReply) {
  if (reply.finishReason === "length") return REPLY_CUT_OFF;
  return (reply.content ?? "").trim() === "" ? REPLY_EMPTY : REPLY_OFF_SCHEMA;
}

const repairTurn = (content: string | null, issue: string): LlmMessage[] => [
  { role: "assistant", content },
  {
    role: "user",
    content: `The reply did not match the required JSON schema:\n${issue}\nReply again with only the JSON value, matching the schema.`,
  },
];

/**
 * The `LlmPort` adapter over the openai client (chat completions and embeddings only). Every call passes the
 * endpoint allow-list, is retried by our own policy and is audited; structured output is asked for
 * as `json_schema` or, where the provider does not honour it, by a JSON-only instruction (A1-T3),
 * and either way checked with its zod schema and repaired once. Requests take the shape the
 * endpoint's provider row in `PROVIDER_REGISTRY` gives. The endpoint is copied and frozen here, so a caller that changes its
 * own object mid-call changes neither the request nor its audit entry. Nothing is thrown across
 * the port. Refused here: an endpoint `ModelEndpoint` does not accept, a retry policy outside 1
 * to `MAX_MODEL_CALL_ATTEMPTS` tries (the audit entry could not record them) and a timeout
 * outside 1 to 2^31 - 1 ms.
 */
export function createLlmClient(options: LlmClientOptions): Result<LlmPort> {
  const endpoint = frozenEndpoint(options.endpoint);
  if (endpoint === null) return err(BAD_ENDPOINT);
  const retry = options.retry ?? DEFAULT_RETRY;
  if (!isIntIn(retry.tries, 1, MAX_MODEL_CALL_ATTEMPTS)) return err(BAD_TRIES);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!isIntIn(timeoutMs, 1, MAX_TIMEOUT_MS)) return err(BAD_TIMEOUT);
  const settings: CallSettings = {
    role: options.role ?? "chat",
    endpoint,
    profile: providerProfile(endpoint.provider),
    apiKey: options.apiKey,
    policy: Object.freeze({ ...options.policy }),
    audit: options.audit,
    env: options.env ?? process.env,
    timeoutMs,
    retry,
    limiter: createLimiter(options.parallel),
  };
  /** `request` with its context fixed by `fixContext`, once per `chat` or `stream`. */
  const fixed = <R extends StreamRequest>(request: R): Result<R> => {
    const context = fixContext(request.context);
    return context.ok ? ok({ ...request, context: context.value }) : context;
  };
  const specOf = (request: ChatRequest, operation: CallSpec["operation"], repair: boolean) => ({
    operation,
    repair,
    context: request.context,
    signal: request.signal,
  });
  const paramsOf = fromThrowable(chatParams, () => UNREPRESENTABLE);

  async function complete(
    request: ChatRequest,
    schema: z.ZodType | undefined,
    repair: boolean,
  ): Promise<Result<Completion>> {
    const params = paramsOf(request, settings.endpoint.model, schema, settings.profile);
    if (!params.ok) return params;
    return runCall(settings, specOf(request, "chat", repair), async (client, signal) => {
      const raw = await client.chat.completions.create(
        { ...params.value, stream: false },
        { signal },
      );
      const wire = WireReply.parse(raw);
      const reply = chatReply(wire);
      const checked = checkOutput(schema, reply.content);
      const outcome = checked.issue === null ? "ok" : "invalid_reply";
      return { reply, ...checked, report: serverReport(wire), outcome };
    });
  }

  function chat<T>(request: StructuredChatRequest<T>): Promise<Result<StructuredChatReply<T>>>;
  function chat(request: ChatRequest): Promise<Result<ChatReply>>;
  async function chat(
    asked: ChatRequest & { readonly schema?: z.ZodType },
  ): Promise<Result<ChatReply | StructuredChatReply<unknown>>> {
    const fixedRequest = fixed(asked);
    if (!fixedRequest.ok) return fixedRequest;
    const request = fixedRequest.value;
    const { schema } = request;
    const first = await complete(request, schema, false);
    if (!first.ok) return first;
    if (schema === undefined) return ok(first.value.reply);
    if (first.value.issue === null) return ok({ ...first.value.reply, output: first.value.output });
    // A reply cut off at the length limit would be cut off again: no repair turn.
    if (first.value.reply.finishReason === "length") return err(REPLY_CUT_OFF);
    const messages = [
      ...request.messages,
      ...repairTurn(first.value.reply.content, first.value.issue),
    ];
    const second = await complete({ ...request, messages }, schema, true);
    if (!second.ok) return second;
    if (second.value.issue !== null) return err(unusable(second.value.reply));
    return ok({ ...second.value.reply, output: second.value.output });
  }

  async function* stream(asked: StreamRequest): AsyncGenerator<LlmStreamEvent> {
    const fixedRequest = fixed(asked);
    if (!fixedRequest.ok) {
      yield { type: "error", error: fixedRequest.error };
      return;
    }
    const request = fixedRequest.value;
    const params = paramsOf(request, settings.endpoint.model, undefined, settings.profile);
    if (!params.ok) {
      yield { type: "error", error: params.error };
      return;
    }
    const stop = new AbortController();
    const signal = request.signal ? AbortSignal.any([request.signal, stop.signal]) : stop.signal;
    const pending: string[] = [];
    let wake: (() => void) | undefined;
    let finished: Result<{ reply: ChatReply }> | undefined;
    const finish = (result: Result<{ reply: ChatReply }>) => {
      finished = result;
      wake?.();
    };
    const emit = (text: string) => {
      pending.push(text);
      wake?.();
    };
    runCall(
      settings,
      { ...specOf(request, "stream", false), signal },
      (client, attemptSignal, progress) =>
        streamAttempt(client, params.value, attemptSignal, progress, emit),
    ).then(finish, (cause) =>
      finish(err(aaError("INTERNAL_UNEXPECTED", "The model call failed", cause))),
    );
    try {
      for (;;) {
        const text = pending.shift();
        if (text !== undefined) yield { type: "delta", text };
        else if (finished !== undefined) break;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    } finally {
      stop.abort();
    }
    yield finished.ok
      ? { type: "done", reply: finished.value.reply }
      : { type: "error", error: finished.error };
  }

  /** Refused before anything is sent: a provider with no embeddings endpoint, bad texts. */
  async function embed(request: EmbedRequest): Promise<Result<EmbedReply>> {
    const supported = checkEmbeddingsProvider(settings.endpoint.provider);
    if (!supported.ok) return supported;
    const checked = checkEmbedRequest(request);
    if (!checked.ok) return checked;
    const context = fixContext(request.context);
    if (!context.ok) return context;
    const texts = Object.freeze([...request.texts]);
    const spec = { operation: "embed", repair: false, context: context.value } as const;
    const done = await runCall(settings, { ...spec, signal: request.signal }, (client, signal) =>
      embedAttempt(client, settings.endpoint.model, texts, signal),
    );
    return done.ok ? ok(done.value.reply) : done;
  }

  return ok({ chat, stream, embed });
}
