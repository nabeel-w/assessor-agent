import {
  type AuditEvent,
  type ClockPort,
  type KeyStorePort,
  type ModelTestReport,
  ok,
  type Result,
} from "@aa/core";
import { createLlmClient, DEFAULT_RETRY, type Environment, resolveApiKey } from "@aa/llm";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { activeConfig, checkConfig, endpointPolicy, engagementPolicy } from "#src/model/config.ts";

/** The one synthetic prompt `aa model test` sends: no evidence, nothing about the engagement. */
const TEST_PROMPT = "Reply with the single word OK.";
const TEST_MAX_TOKENS = 16;

export interface ModelTestDeps {
  readonly keyStore: KeyStorePort;
  readonly env: Environment;
  readonly clock: ClockPort;
}

type CalledPayload = Extract<AuditEvent, { action: "model.called" }>["payload"];

/**
 * `aa model test`: one tiny synthetic chat call to the configured chat model, through the same
 * checks as every call (setup checks here, then `@aa/llm`'s allow-list and hosted gate), audited
 * like any call. Reports the round trip's latency and the model id the server reported.
 * The key is read from where the config says (keychain or the named variable), never printed.
 */
export async function testChatModel(
  engagement: OpenEngagement,
  deps: ModelTestDeps,
): Promise<Result<ModelTestReport>> {
  const { config } = activeConfig(engagement.log);
  const policy = engagementPolicy(engagement);
  const checked = checkConfig(config, policy);
  if (!checked.ok) return checked;
  const endpoint = config.chat;
  const apiKey = await resolveApiKey(endpoint, deps);
  if (!apiKey.ok) return apiKey;
  let called: CalledPayload | undefined;
  const client = createLlmClient({
    endpoint,
    apiKey: apiKey.value,
    policy: endpointPolicy(config, policy),
    audit: (event) => {
      if (event.action === "model.called") called = event.payload;
      return engagement.log.append("assessor", event);
    },
    env: deps.env,
    retry: { ...DEFAULT_RETRY, tries: 1 },
  });
  if (!client.ok) return client;
  const started = deps.clock.now();
  const reply = await client.value.chat({
    messages: [{ role: "user", content: TEST_PROMPT }],
    maxTokens: TEST_MAX_TOKENS,
  });
  if (!reply.ok) return reply;
  const elapsed = deps.clock.now().since(started).total("milliseconds");
  return ok({
    engagementId: engagement.manifest.id,
    provider: endpoint.provider,
    host: new URL(endpoint.baseUrl).host,
    model: endpoint.model,
    serverModel: called?.serverModel ?? null,
    latencyMs: Math.max(0, Math.round(elapsed)),
  });
}
