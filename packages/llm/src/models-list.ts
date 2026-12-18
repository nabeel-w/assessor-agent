import {
  type ApiKey,
  aaError,
  err,
  type ModelEndpoint,
  ModelName,
  ok,
  type Result,
} from "@aa/core";
import { allowEndpoint } from "#src/allow-list.ts";
import { PROBE_TIMEOUT_MS, type ProbeOptions, probeFailure } from "#src/probe.ts";
import { providerProfile } from "#src/provider-registry.ts";
import { guardedFetch, newMeter } from "#src/transport.ts";

/** The most model names one listing returns; a server offering more is cut, in its own order. */
export const MAX_LISTED_MODELS = 500;

export interface ListModelsOptions extends ProbeOptions {
  /** The key the provider wants for its listing, or null (local servers need none). */
  readonly apiKey: ApiKey | null;
}

const REFUSED = (status: number) =>
  aaError(
    "INTERNAL_MODEL_UNAVAILABLE",
    `The model server refused to list its models (HTTP ${status})`,
  );
const UNREADABLE = aaError(
  "INTERNAL_MODEL_UNAVAILABLE",
  "The model server's list of models could not be read",
);

/** A provider's prefix that is not part of the model name used in calls (Gemini's `models/`). */
const PREFIX = "models/";

const idOf = (entry: unknown): unknown => {
  if (typeof entry !== "object" || entry === null) return undefined;
  const record = entry as Record<string, unknown>;
  return record.id ?? record.name ?? record.model;
};

/**
 * The model names in a listing body: the OpenAI shape (`{ data: [{ id }] }`) that every provider
 * in the registry answers with, or Ollama's native `{ models: [{ name }] }`. Names that are not
 * valid model names are dropped, duplicates kept once, in the server's order, sorted for a list.
 */
export function modelNamesOf(body: unknown): ModelName[] {
  if (typeof body !== "object" || body === null) return [];
  const { data, models } = body as Record<string, unknown>;
  const entries = Array.isArray(data) ? data : Array.isArray(models) ? models : [];
  const names = new Set<ModelName>();
  for (const entry of entries) {
    const raw = idOf(entry);
    if (typeof raw !== "string") continue;
    const name = ModelName.safeParse(raw.startsWith(PREFIX) ? raw.slice(PREFIX.length) : raw);
    if (name.success) names.add(name.data);
    if (names.size >= MAX_LISTED_MODELS) break;
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

/**
 * The models an endpoint offers, for the model picker of the TUI: one `GET models` under the
 * endpoint, no evidence sent, through the same allow-list and transport as every model call
 * (redirects refused, certificates always checked, hosted endpoints only when allowed). The key,
 * when given, goes only in the provider's auth header.
 */
export async function listModels(
  endpoint: Pick<ModelEndpoint, "provider" | "baseUrl">,
  options: ListModelsOptions,
): Promise<Result<ModelName[]>> {
  const allowed = allowEndpoint(options.policy, endpoint, options.env);
  if (!allowed.ok) return allowed;
  const meter = newMeter();
  const auth = providerProfile(endpoint.provider).auth;
  const request = guardedFetch(allowed.value, options.apiKey, auth, meter);
  const timeout = AbortSignal.timeout(options.timeoutMs ?? PROBE_TIMEOUT_MS);
  try {
    const response = await request(`${allowed.value.base}models`, { signal: timeout });
    if (!response.ok) {
      await response.body?.cancel();
      return err(REFUSED(response.status));
    }
    const body: unknown = await response.json().catch(() => undefined);
    return body === undefined ? err(UNREADABLE) : ok(modelNamesOf(body));
  } catch (thrown) {
    return err(meter.refusal ?? probeFailure(thrown, timeout.aborted));
  }
}
