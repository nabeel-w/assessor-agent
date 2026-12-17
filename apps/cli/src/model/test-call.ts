import { type AuditEvent, type ClockPort, type ModelTestReport, ok, type Result } from "@aa/core";
import { DEFAULT_RETRY } from "@aa/llm";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";

/** The one synthetic prompt `aa model test` sends: no evidence, nothing about the engagement. */
const TEST_PROMPT = "Reply with the single word OK.";
const TEST_MAX_TOKENS = 16;

export interface ModelTestDeps extends ModelClientDeps {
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
  let called: CalledPayload | undefined;
  const client = await modelClient(engagement, "chat", deps, {
    retry: { ...DEFAULT_RETRY, tries: 1 },
    onEvent: (event) => {
      if (event.action === "model.called") called = event.payload;
    },
  });
  if (!client.ok) return client;
  const { port, endpoint } = client.value;
  const started = deps.clock.now();
  const reply = await port.chat({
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
