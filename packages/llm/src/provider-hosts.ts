import type { ModelProvider } from "@aa/core";

/**
 * The registered API host of each provider id that has one, from decision 0002's registry. These
 * ids are only ever served from that host, over https on the default port; the A1-T2 registry
 * builds on this table rather than copying it. `openai-compatible` and the local server ids
 * (`llama-cpp`, `ollama`, `vllm`) take a user-supplied base URL and have no entry.
 */
export const PROVIDER_HOSTS: Readonly<Partial<Record<ModelProvider, string>>> = Object.freeze({
  openai: "api.openai.com",
  anthropic: "api.anthropic.com",
  gemini: "generativelanguage.googleapis.com",
  openrouter: "openrouter.ai",
});

/**
 * True when `url` may serve `provider`: the id has no registered host, or the URL's origin is
 * exactly `https://<registered host>`. A key for a fixed id is never sent anywhere else.
 */
export function endpointMatchesProvider(provider: ModelProvider, url: URL): boolean {
  const host = Object.hasOwn(PROVIDER_HOSTS, provider) ? PROVIDER_HOSTS[provider] : undefined;
  return host === undefined || url.origin === `https://${host}`;
}
