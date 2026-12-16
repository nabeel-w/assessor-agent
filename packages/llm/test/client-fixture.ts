import { afterEach } from "bun:test";
import {
  ApiKey,
  type LlmStreamEvent,
  type ModelCallOutcome,
  type ModelEndpoint,
  type ModelProvider,
} from "@aa/core";
import type { RetryPolicy } from "#src/call.ts";
import { createLlmClient, type LlmClientOptions } from "#src/client.ts";
import {
  localEndpoint,
  type MockModelServer,
  mockModelServer,
  recordingSink,
} from "./mock-server.ts";

/** A retry policy that records its waits instead of sleeping. */
export function instantRetry(): RetryPolicy & { readonly waits: number[] } {
  const waits: number[] = [];
  return {
    tries: 3,
    baseDelayMs: 100,
    random: () => 0.5,
    sleep: async (ms) => void waits.push(ms),
    waits,
  };
}

export const PLANTED_KEY = "sk-synthetic-planted-0123456789";

const servers: MockModelServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

/** A client for `endpoint` with a recording audit sink and instant retries. */
export function connect(endpoint: ModelEndpoint, overrides: Partial<LlmClientOptions> = {}) {
  const audit = recordingSink();
  const retry = instantRetry();
  const created = createLlmClient({
    endpoint,
    apiKey: null,
    policy: { classification: "P", allowHosted: false, insecureLan: false },
    audit: audit.sink,
    env: {},
    retry,
    ...overrides,
  });
  if (!created.ok) throw new Error(`synthetic client refused: ${created.error.message}`);
  const client = created.value;
  const outcomes = (): ModelCallOutcome[] =>
    audit.events.flatMap((event) =>
      event.action === "model.called" ? [event.payload.outcome] : [],
    );
  return { client, audit, retry, outcomes };
}

/** A started mock server (stopped after the test) and a client for it, as a local `provider`. */
export function setup(overrides: Partial<LlmClientOptions> = {}, provider?: ModelProvider) {
  const server = mockModelServer();
  servers.push(server);
  const endpoint = { ...localEndpoint(server.baseUrl), ...(provider && { provider }) };
  return { server, ...connect(endpoint, overrides) };
}

/** A second server, stopped after the test; for "never contacted" checks. */
export function otherServer(): MockModelServer {
  const server = mockModelServer();
  servers.push(server);
  return server;
}

export const plantedKey = () => {
  const key = ApiKey.from(PLANTED_KEY);
  if (!key.ok) throw new Error("synthetic key refused");
  return key.value;
};

export const USER = [{ role: "user" as const, content: "Synthetic question?" }];

/** Every event of a stream, in order. */
export async function collect(events: AsyncIterable<LlmStreamEvent>): Promise<LlmStreamEvent[]> {
  const out: LlmStreamEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}
