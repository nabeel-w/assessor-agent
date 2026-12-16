import type { AuditLog } from "@aa/audit";
import {
  type Classification,
  type ModelConfigReport,
  type ModelEndpoint,
  type ModelEndpointUrl,
  ModelName,
  ModelRole,
  ok,
  ProviderConfig,
  type Result,
} from "@aa/core";
import {
  allowEndpoint,
  checkEmbeddingsProvider,
  checkHostedPolicy,
  type EndpointPolicy,
  isHostedEndpoint,
} from "@aa/llm";
import type { OpenEngagement } from "#src/engagement/session.ts";

/** What reading the configuration needs of an open engagement. */
type OpenedEngagement = Pick<OpenEngagement, "manifest" | "log">;

/**
 * The model name asked of the local server `aa init` named, until `aa model set` names one.
 * llama.cpp's `llama-server` serves the model it loaded whatever name is asked; Ollama and vLLM
 * need the real name, given with `aa model set`.
 */
export const LOCAL_DEFAULT_MODEL = ModelName.parse("default");

/**
 * The configuration before any `aa model set`: both roles on the local server `aa init` named
 * (as llama.cpp, whose request shape every local server takes), no key, hosted not allowed.
 */
export const baselineConfig = (endpoint: ModelEndpointUrl): ProviderConfig => {
  const local: ModelEndpoint = {
    provider: "llama-cpp",
    baseUrl: endpoint,
    model: LOCAL_DEFAULT_MODEL,
    apiKey: { from: "none" },
  };
  return { chat: local, embeddings: local, allowHosted: false };
};

/** The configuration in force, and whether it was set (false: the init baseline). */
export interface ActiveConfig {
  readonly config: ProviderConfig;
  readonly configured: boolean;
}

/**
 * The engagement's model configuration: the newest `model.configured` entry of its audit log,
 * sealed and signed (the single place it is kept), else the baseline from its creation entry.
 */
export function activeConfig(log: AuditLog): ActiveConfig {
  const recorded = log.modelConfig;
  return recorded === null
    ? { config: baselineConfig(log.created.endpoint), configured: false }
    : { config: recorded, configured: true };
}

/** The roles whose endpoint is hosted: not loopback, private or link-local (Amendment A1). */
export const hostedRoles = (config: ProviderConfig): ModelRole[] =>
  ModelRole.options.filter((role) => isHostedEndpoint(config[role].baseUrl));

/**
 * `current` with `role` moved to `endpoint`. A hosted endpoint for `role` is allowed only by this
 * command's `--allow-hosted` (Amendment A1: an explicit choice each time). Otherwise the record
 * of `--allow-hosted` is kept only while the other role stays hosted, so it never outlives the
 * hosted endpoints it allowed, and it is never recorded for a configuration with none.
 */
export function withRole(
  current: ProviderConfig,
  role: ModelRole,
  endpoint: ModelEndpoint,
  allowHosted: boolean,
): ProviderConfig {
  const next = { ...current, [role]: endpoint };
  const hosted = hostedRoles(next);
  const allowed = hosted.includes(role)
    ? allowHosted
    : hosted.length > 0 && (allowHosted || current.allowHosted);
  return ProviderConfig.parse({ ...next, allowHosted: allowed });
}

/** What the setup checks need to know about the engagement. */
export interface EngagementPolicy {
  readonly classification: Classification;
  /** `--insecure-lan` as `aa init` recorded it. */
  readonly insecureLan: boolean;
}

/** The engagement's own facts the checks read: its classification and init's `--insecure-lan`. */
export const engagementPolicy = ({ manifest, log }: OpenedEngagement): EngagementPolicy => ({
  classification: manifest.classification,
  insecureLan: log.created.insecureLan,
});

/** The allow-list policy for `config` on an engagement. */
export const endpointPolicy = (
  config: ProviderConfig,
  engagement: EngagementPolicy,
): EndpointPolicy => ({ ...engagement, allowHosted: config.allowHosted });

/**
 * The setup checks (Amendment A1, checked again before every model call by `@aa/llm`): the
 * hosted gate (refused for OS, P, S and TS with exit 2; NC needs `--allow-hosted` and https),
 * then each role through the endpoint allow-list (a fixed provider only at its own base URL, TLS
 * off the machine, no key over plain http), and an embeddings provider that has embeddings.
 * Proxy variables are checked at call time, where they apply.
 */
export function checkConfig(config: ProviderConfig, engagement: EngagementPolicy): Result<void> {
  const hosted = checkHostedPolicy(engagement.classification, config);
  if (!hosted.ok) return hosted;
  const policy = endpointPolicy(config, engagement);
  for (const role of ModelRole.options) {
    const endpoint = config[role];
    const allowed = allowEndpoint(policy, endpoint, {}, endpoint.apiKey.from !== "none");
    if (!allowed.ok) return allowed;
  }
  const embeddings = checkEmbeddingsProvider(config.embeddings.provider);
  return embeddings.ok ? ok(undefined) : embeddings;
}

/** `aa model list`, `aa model set` and `aa doctor`: the configuration in force; never a key. */
export function configReport({ manifest, log }: OpenedEngagement): ModelConfigReport {
  const active = activeConfig(log);
  return {
    engagementId: manifest.id,
    classification: manifest.classification,
    configured: active.configured,
    config: active.config,
    hosted: hostedRoles(active.config),
  };
}
