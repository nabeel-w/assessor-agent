import { afterEach, expect, test } from "bun:test";
import { auditedEngagement, unwrap, verified } from "@aa/audit/testing";
import type { PromptVersion } from "@aa/core";
import { createLlmClient } from "@aa/llm";
import { completion, localEndpoint, mockModelServer } from "@aa/llm/testing";

/**
 * The wiring P5-T1 expects: the LLM client's audit sink is the engagement's audit log, through
 * `@aa/audit`'s public API. A model call against the synthetic mock server becomes one signed,
 * sealed entry that the next unlock can decrypt and `aa audit verify` counts.
 */
const server = mockModelServer();
afterEach(() => server.stop());

test("a model call is appended to the engagement's signed audit log", async () => {
  const engagement = await auditedEngagement(1);
  server.script(completion("Synthetic answer."));
  const client = unwrap(
    createLlmClient({
      endpoint: localEndpoint(server.baseUrl),
      apiKey: null,
      policy: { classification: "P", allowHosted: false, insecureLan: false },
      audit: (event) => engagement.log.append("agent", event),
      env: {},
    }),
  );
  const reply = await client.chat({ messages: [{ role: "user", content: "Synthetic question?" }] });
  expect(reply.ok).toBe(true);
  const report = await verified(engagement);
  expect(report).toMatchObject({ status: "intact", entries: 2, signedEntries: 2 });
  unwrap(await engagement.reopen());
});

test("a call the log would refuse to record is never sent", async () => {
  const engagement = await auditedEngagement(1);
  const sent = server.requests.length;
  const client = unwrap(
    createLlmClient({
      endpoint: localEndpoint(server.baseUrl),
      apiKey: null,
      policy: { classification: "P", allowHosted: false, insecureLan: false },
      audit: (event) => engagement.log.append("agent", event),
      env: {},
    }),
  );
  const context = { promptVersion: "not a version" as PromptVersion };
  const reply = await client.chat({ messages: [{ role: "user", content: "Synthetic?" }], context });
  expect(reply).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
  expect(server.requests).toHaveLength(sent);
  expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 1 });
});
