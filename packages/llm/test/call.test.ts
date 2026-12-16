import { describe, expect, test } from "bun:test";
import { ChunkId, type PromptVersion } from "@aa/core";
import { z } from "zod";
import { cancellableSleep, type RetryPolicy } from "#src/call.ts";
import { createLlmClient } from "#src/client.ts";
import { setup, USER } from "./client-fixture.ts";
import {
  completion,
  type Handler,
  localEndpoint,
  recordingSink,
  status,
  streamed,
} from "./mock-server.ts";

/** Contexts whose audit entry the `model.called` schema refuses: such a call is never sent. */
const UNAUDITABLE = {
  "a prompt version that is not <name>@<n>": { promptVersion: "Propose" as PromptVersion },
  "more than 10,000 chunk ids": {
    chunkIds: Array.from({ length: 10_001 }, () => ChunkId.generate()),
  },
  "a prompt version the log would redact": {
    promptVersion: "sk-abcdefghijklmnopqrst@1" as PromptVersion,
  },
  "chunk ids that are not an array": { chunkIds: 5 as never },
  "a context that is not an object": "propose@1" as never,
};

describe("a call whose audit entry would not parse", () => {
  test.each(Object.entries(UNAUDITABLE))("is refused before sending: %s", async (_, context) => {
    const { server, client, audit } = setup();
    server.script(completion("never"));
    const reply = await client.chat({ messages: USER, context });
    expect(reply).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    expect(server.requests).toHaveLength(0);
    expect(audit.events).toHaveLength(0);
  });

  test("is refused before sending when streamed", async () => {
    const { server, client } = setup();
    server.script(streamed(["never"]));
    const events = [];
    for await (const event of client.stream({
      messages: USER,
      context: UNAUDITABLE["more than 10,000 chunk ids"],
    })) {
      events.push(event);
    }
    expect(events).toMatchObject([{ type: "error", error: { code: "USER_INVALID_ARGUMENT" } }]);
    expect(server.requests).toHaveLength(0);
  });

  test("the recording sink refuses what the real schema refuses", async () => {
    const { sink, events } = recordingSink();
    const bad = { action: "model.called", payload: { role: "chat" } } as never;
    expect(await sink(bad)).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    expect(events).toHaveLength(0);
  });
});

describe("a caller that changes its chunk id array during the call", () => {
  /** A handler that, while the request is in flight, swaps the first id and adds 10,001 more. */
  const mutating =
    (ids: ChunkId[], then: Handler): Handler =>
    (request) => {
      ids[0] = ChunkId.generate();
      ids.push(...Array.from({ length: 10_001 }, () => ChunkId.generate()));
      return then(request);
    };
  const recorded = (events: { payload: unknown }[]) =>
    events.map((event) => (event.payload as { chunkIds: string[] }).chunkIds);

  test("changes neither the chat entry nor the call's outcome", async () => {
    const { server, client, audit } = setup();
    const ids = [ChunkId.generate(), ChunkId.generate()];
    const sent = [...ids];
    server.script(mutating(ids, completion("ok")));
    const reply = await client.chat({ messages: USER, context: { chunkIds: ids } });
    expect(reply.ok).toBe(true);
    expect(recorded(audit.events)).toEqual([sent]);
  });

  test("changes neither entry of a structured call and its repair turn", async () => {
    const { server, client, audit } = setup();
    const ids = [ChunkId.generate()];
    const sent = [...ids];
    server.script(mutating(ids, completion("not json")), completion('{"answer":"yes"}'));
    const schema = z.object({ answer: z.string() });
    const reply = await client.chat({ messages: USER, schema, context: { chunkIds: ids } });
    expect(reply).toMatchObject({ ok: true, value: { output: { answer: "yes" } } });
    expect(recorded(audit.events)).toEqual([sent, sent]);
  });

  test("changes neither the stream's entry nor its end", async () => {
    const { server, client, audit } = setup();
    const ids = [ChunkId.generate()];
    const sent = [...ids];
    server.script(mutating(ids, streamed(["a", "b"])));
    const events = [];
    for await (const event of client.stream({ messages: USER, context: { chunkIds: ids } })) {
      events.push(event);
    }
    expect(events.at(-1)).toMatchObject({ type: "done" });
    expect(recorded(audit.events)).toEqual([sent]);
  });
});

describe("createLlmClient", () => {
  const options = (overrides: { tries?: number; timeoutMs?: number }) => ({
    endpoint: localEndpoint("http://127.0.0.1:9/v1"),
    apiKey: null,
    policy: { classification: "P", allowHosted: false, insecureLan: false } as const,
    audit: recordingSink().sink,
    env: {},
    ...(overrides.timeoutMs !== undefined && { timeoutMs: overrides.timeoutMs }),
    ...(overrides.tries !== undefined && {
      retry: { tries: overrides.tries, baseDelayMs: 1, sleep: cancellableSleep, random: () => 0 },
    }),
  });

  test.each([0, 11, 2.5, Number.NaN])("refuses %p tries (the entry records 1 to 10)", (tries) => {
    expect(createLlmClient(options({ tries }))).toMatchObject({
      ok: false,
      error: { code: "USER_INVALID_ARGUMENT" },
    });
  });

  test.each([0, -1, 1.5, 2 ** 31])("refuses a %p ms timeout", (timeoutMs) => {
    expect(createLlmClient(options({ timeoutMs })).ok).toBe(false);
  });

  test("takes 1 and 10 tries", () => {
    expect(createLlmClient(options({ tries: 1 })).ok).toBe(true);
    expect(createLlmClient(options({ tries: 10 })).ok).toBe(true);
  });
});

describe("an audit sink that throws", () => {
  const throwing = async () => {
    throw new Error("synthetic disk full");
  };

  test("fails chat() with INTERNAL_IO, without throwing or passing its message on", async () => {
    const { server, client } = setup({ audit: throwing });
    server.script(completion("ok"));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_IO" } });
    expect(JSON.stringify(reply)).not.toContain("synthetic disk full");
  });

  test("a sink that answers with something other than a Result fails the call", async () => {
    for (const answer of [undefined, null, { ok: "yes" }, { ok: false, error: "disk" }]) {
      const { server, client } = setup({ audit: async () => answer as never });
      server.script(completion("ok"));
      const reply = await client.chat({ messages: USER });
      expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_IO" } });
    }
  });

  test("ends stream() with an INTERNAL_IO error event", async () => {
    const { server, client } = setup({ audit: throwing });
    server.script(streamed(["a"]));
    const events = [];
    for await (const event of client.stream({ messages: USER })) events.push(event);
    expect(events.at(-1)).toMatchObject({ type: "error", error: { code: "INTERNAL_IO" } });
  });
});

describe("the retry wait", () => {
  test("ends as soon as the caller cancels", async () => {
    const slow: RetryPolicy = {
      tries: 3,
      baseDelayMs: 60_000,
      sleep: cancellableSleep,
      random: () => 1,
    };
    const { server, client, audit } = setup({ retry: slow });
    server.script(status(503), completion("never"));
    const controller = new AbortController();
    const started = performance.now();
    const pending = client.chat({ messages: USER, signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    expect(await pending).toMatchObject({ ok: false, error: { code: "USER_CANCELLED" } });
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(server.requests).toHaveLength(1);
    expect(audit.events[0]?.payload).toMatchObject({ attempts: 1, outcome: "cancelled" });
  });

  test("cancellableSleep waits its time, or returns at once on an aborted signal", async () => {
    const started = performance.now();
    await cancellableSleep(20, undefined);
    expect(performance.now() - started).toBeGreaterThanOrEqual(15);
    const aborted = AbortSignal.abort();
    const before = performance.now();
    await cancellableSleep(60_000, aborted);
    expect(performance.now() - before).toBeLessThan(1_000);
  });
});
