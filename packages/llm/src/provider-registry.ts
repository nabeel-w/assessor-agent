import { aaError, err, type ModelProvider, ok, type Result } from "@aa/core";

/**
 * The provider registry (Amendment A1; decision 0002): one table, the single source of truth for
 * how each provider id is reached and which parts of the chat-completions request it takes.
 * Every provider is called through the same `openai` client at its OpenAI-compatible endpoint, so
 * nothing here is code: only data the one adapter reads. Decision 0002's `local` id is the three
 * local server ids (`llama-cpp`, `ollama`, `vllm`), which differ only in their usual port.
 */

/**
 * Where a provider's base URL comes from. `pinned`: the provider is served only from this URL;
 * any other is refused. `default`: a local server's usual address, which the assessor may change.
 * `user`: no default, the assessor gives the URL (`openai-compatible`).
 */
export type ProviderBase =
  | { readonly kind: "pinned"; readonly url: string }
  | { readonly kind: "default"; readonly url: string }
  | { readonly kind: "user" };

/**
 * How the API key can be sent, one entry per style. Every provider's OpenAI-compatible endpoint
 * (Anthropic's, Gemini's and Azure OpenAI's v1 API included) takes it as
 * `Authorization: Bearer <key>`. A new style (such as `x-api-key`) is added here and in
 * `authHeaders`; the transport and redaction tests run over every entry (#114).
 */
export const AUTH_STYLES = ["bearer"] as const;
export type AuthStyle = (typeof AUTH_STYLES)[number];

/** Whether the provider serves `/v1/embeddings`: `if_offered` depends on the server. */
export type EmbeddingsSupport = "yes" | "no" | "if_offered";

/** The request field that caps the reply's length. */
export type MaxTokensField = "max_tokens" | "max_completion_tokens";

export interface ProviderProfile {
  readonly base: ProviderBase;
  /** The environment variable an assessor would usually keep the key in, or null for none. */
  readonly keyVariable: string | null;
  readonly auth: AuthStyle;
  readonly embeddings: EmbeddingsSupport;
  /**
   * True when the provider honours `response_format: { type: "json_schema" }`. Otherwise it is
   * not sent: the schema goes in a JSON-only instruction instead (A1-T3, `#src/structured.ts`),
   * and the reply is still parsed with the zod schema and repaired once.
   */
  readonly jsonSchema: boolean;
  readonly maxTokensField: MaxTokensField;
  /** True when the provider takes `seed` (BUILD-SPEC: seed passed where the server supports it). */
  readonly seed: boolean;
  /**
   * True when the provider takes `temperature` 0 (BUILD-SPEC: temperature 0 by default). When
   * false it is not sent and the provider's own default applies.
   */
  readonly temperature: boolean;
}

/** A local server: the assessor's machine or LAN; it takes the whole OpenAI request shape. */
const localServer = (url: string): ProviderProfile => ({
  base: { kind: "default", url },
  keyVariable: null,
  auth: "bearer",
  embeddings: "yes",
  jsonSchema: true,
  maxTokensField: "max_tokens",
  seed: true,
  temperature: true,
});

/**
 * The registry. Hosted rows follow each provider's OpenAI-compatibility documentation, checked
 * again on 19 December 2026 (#114):
 * - `openai`: `max_tokens` is refused by its reasoning models, so `max_completion_tokens`, which
 *   every current chat model takes; `seed` and `json_schema` are supported.
 * - `anthropic`: its OpenAI SDK compatibility page ignores `seed`; `response_format` takes only
 *   `json_schema` with `strict: true`, under its structured-output schema rules, which refuse
 *   (HTTP 400) the length, size and number bounds our zod schemas carry, so the JSON-only
 *   instruction is used instead (owner decision on #128); Claude 4.7 and later models refuse a
 *   `temperature` below 1 (HTTP 400), so none is sent; no embeddings endpoint.
 * - `gemini`: supports `json_schema` structured output and `/embeddings` on its OpenAI
 *   endpoint; `seed` is not documented there, so not sent.
 * - `openrouter`: `json_schema` and `seed` depend on the model it routes to, so neither is
 *   assumed; it has no embeddings endpoint.
 * - `openai-compatible` (Groq, Mistral, Together, Azure OpenAI, ...): only the common core of the
 *   request is assumed, so neither `json_schema` nor `seed` is sent.
 * A server that refuses `json_schema` with HTTP 400 anyway is asked once more with the
 * instruction (#120, `#src/client.ts`).
 */
export const PROVIDER_REGISTRY: Readonly<Record<ModelProvider, ProviderProfile>> = Object.freeze({
  "llama-cpp": localServer("http://127.0.0.1:8080/v1"),
  ollama: localServer("http://127.0.0.1:11434/v1"),
  vllm: localServer("http://127.0.0.1:8000/v1"),
  openai: {
    base: { kind: "pinned", url: "https://api.openai.com/v1/" },
    keyVariable: "OPENAI_API_KEY",
    auth: "bearer",
    embeddings: "yes",
    jsonSchema: true,
    maxTokensField: "max_completion_tokens",
    seed: true,
    temperature: true,
  },
  anthropic: {
    base: { kind: "pinned", url: "https://api.anthropic.com/v1/" },
    keyVariable: "ANTHROPIC_API_KEY",
    auth: "bearer",
    embeddings: "no",
    jsonSchema: false,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: false,
  },
  gemini: {
    base: { kind: "pinned", url: "https://generativelanguage.googleapis.com/v1beta/openai/" },
    keyVariable: "GEMINI_API_KEY",
    auth: "bearer",
    embeddings: "yes",
    jsonSchema: true,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
  openrouter: {
    base: { kind: "pinned", url: "https://openrouter.ai/api/v1/" },
    keyVariable: "OPENROUTER_API_KEY",
    auth: "bearer",
    embeddings: "no",
    jsonSchema: false,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
  "openai-compatible": {
    base: { kind: "user" },
    keyVariable: null,
    auth: "bearer",
    embeddings: "if_offered",
    jsonSchema: false,
    maxTokensField: "max_tokens",
    seed: false,
    temperature: true,
  },
});

/** The registry row for `provider`. */
export const providerProfile = (provider: ModelProvider): ProviderProfile =>
  PROVIDER_REGISTRY[provider];

/** The request headers that carry `key` in `style`. */
export function authHeaders(style: AuthStyle, key: string): Readonly<Record<string, string>> {
  switch (style) {
    case "bearer":
      return { authorization: `Bearer ${key}` };
  }
}

const NO_EMBEDDINGS = aaError(
  "USER_INVALID_ARGUMENT",
  "This provider has no embeddings endpoint; use a local server or another provider for embeddings",
);

/**
 * Refuses a provider with no embeddings endpoint (`anthropic`, `openrouter`) for the embeddings
 * role; the chat and embeddings providers are configured separately, so a hosted chat model can
 * pair with local embeddings. `if_offered` passes: the server decides.
 */
export const checkEmbeddingsProvider = (provider: ModelProvider): Result<void> =>
  providerProfile(provider).embeddings === "no" ? err(NO_EMBEDDINGS) : ok(undefined);
