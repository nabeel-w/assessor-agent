import { afterEach, beforeEach, expect, test } from "bun:test";
import { auditedEngagement, unwrap, verified } from "@aa/audit/testing";
import { ChunkId, type ModelEndpoint, type PromptVersion } from "@aa/core";
import { createLlmClient } from "@aa/llm";
import {
  completion,
  type Handler,
  localEndpoint,
  type MockModelServer,
  mockModelServer,
} from "@aa/llm/testing";

/**
 * The wiring P5-T1 expects: the LLM client's audit sink is the engagement's audit log, through
 * `@aa/audit`'s public API. A model call against the synthetic mock server becomes one signed,
 * sealed entry that the next unlock can decrypt and `aa audit verify` counts.
 */
let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

type Engagement = Awaited<ReturnType<typeof auditedEngagement>>;

const clientFor = (
  engagement: Engagement,
  endpoint: ModelEndpoint = localEndpoint(server.baseUrl),
) =>
  unwrap(
    createLlmClient({
      endpoint,
      apiKey: null,
      policy: { classification: "P", allowHosted: false, insecureLan: false },
      audit: (event) => engagement.log.append("agent", event),
      env: {},
    }),
  );

const ask = (content: string) => [{ role: "user" as const, content }];

test("a model call is appended to the engagement's signed audit log", async () => {
  const engagement = await auditedEngagement(1);
  server.script(completion("Synthetic answer."));
  const reply = await clientFor(engagement).chat({ messages: ask("Synthetic question?") });
  expect(reply.ok).toBe(true);
  const report = await verified(engagement);
  expect(report).toMatchObject({ status: "intact", entries: 2, signedEntries: 2 });
  unwrap(await engagement.reopen());
});

/** A secret-shaped value is valid where it is set, but the log would redact it into an invalid entry. */
const REFUSED = {
  "a prompt version that is not <name>@<n>": {
    model: "synthetic-model",
    promptVersion: "not a version" as PromptVersion,
  },
  "a model name the log would redact": {
    model: "sk-abcdefghijklmnopqrstuvwx",
    promptVersion: undefined,
  },
  "a prompt version the log would redact": {
    model: "synthetic-model",
    promptVersion: "sk-abcdefghijklmnopqrst@1" as PromptVersion,
  },
};

test.each(Object.entries(REFUSED))(
  "a call the log would refuse to record is never sent: %s",
  async (_, { model, promptVersion }) => {
    const engagement = await auditedEngagement(1);
    const client = clientFor(engagement, { ...localEndpoint(server.baseUrl), model });
    const context = promptVersion === undefined ? {} : { promptVersion };
    const reply = await client.chat({ messages: ask("Synthetic?"), context });
    expect(reply).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    expect(server.requests).toHaveLength(0);
    expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 1 });
  },
);

test("a caller that changes its chunk ids mid-call cannot make the entry fail", async () => {
  const engagement = await auditedEngagement(1);
  const ids = [ChunkId.generate()];
  const swell: Handler = (request) => {
    ids.push(...Array.from({ length: 10_001 }, () => ChunkId.generate()));
    return completion("Synthetic answer.")(request);
  };
  server.script(swell);
  const client = clientFor(engagement);
  const reply = await client.chat({ messages: ask("Synthetic?"), context: { chunkIds: ids } });
  expect(reply.ok).toBe(true);
  expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 2 });
});
