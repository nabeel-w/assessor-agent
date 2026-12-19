import type { ModelProvider } from "@aa/core";
import { PROVIDER_REGISTRY } from "#src/provider-registry.ts";

/** The pinned base URL of each provider id that has one, from the registry. */
const PINNED_BASES: Readonly<Partial<Record<ModelProvider, string>>> = Object.freeze(
  Object.fromEntries(
    Object.entries(PROVIDER_REGISTRY).flatMap(([id, profile]) =>
      profile.base.kind === "pinned" ? [[id, profile.base.url]] : [],
    ),
  ),
);

/**
 * The registered API host of each provider id that has one, derived from the registry's pinned
 * base URLs (decision 0002). These ids are only ever served from that host, over https on the
 * default port. `openai-compatible` and the local server ids (`llama-cpp`, `ollama`, `vllm`) take
 * a user-supplied base URL and have no entry.
 */
export const PROVIDER_HOSTS: Readonly<Partial<Record<ModelProvider, string>>> = Object.freeze(
  Object.fromEntries(Object.entries(PINNED_BASES).map(([id, url]) => [id, new URL(url).host])),
);

const pinnedBase = (provider: ModelProvider): string | undefined =>
  Object.hasOwn(PINNED_BASES, provider) ? PINNED_BASES[provider] : undefined;

/**
 * True when `url` is the base URL `provider` is pinned to (a trailing `/` aside), or the id has
 * none. The allow-list and the API-key lookup both use it, so a fixed id's key and requests go
 * only under its registered path.
 */
export function endpointIsPinnedBase(provider: ModelProvider, url: URL): boolean {
  const base = pinnedBase(provider);
  const href = url.href.endsWith("/") ? url.href : `${url.href}/`;
  return base === undefined || href === base;
}
