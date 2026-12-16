import { describe, expect, test } from "bun:test";
import { collect, setup, USER } from "./client-fixture.ts";
import { stalled, status, streamed } from "./mock-server.ts";

describe("stream", () => {
  test("yields deltas in order, then the whole reply with usage", async () => {
    const { server, client, audit } = setup();
    server.script(streamed(["Synthetic ", "streamed ", "answer."]));
    const events = await collect(client.stream({ messages: USER }));
    expect(events).toEqual([
      { type: "delta", text: "Synthetic " },
      { type: "delta", text: "streamed " },
      { type: "delta", text: "answer." },
      {
        type: "done",
        reply: {
          content: "Synthetic streamed answer.",
          toolCalls: [],
          finishReason: "stop",
          promptTokens: 12,
          completionTokens: 5,
        },
      },
    ]);
    expect(server.requests[0]?.body).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(audit.events[0]?.payload).toMatchObject({ operation: "stream", outcome: "ok" });
  });

  test("a 5xx before any text is retried", async () => {
    const { server, client } = setup();
    server.script(status(503), streamed(["ok"]));
    const events = await collect(client.stream({ messages: USER }));
    expect(events.at(-1)).toMatchObject({ type: "done", reply: { content: "ok" } });
    expect(server.requests).toHaveLength(2);
  });

  test("a failure after text was handed out ends with an error and is not retried", async () => {
    const { server, client, audit } = setup();
    server.script(streamed(["partial ", "text"], { garbleAfter: 1 }), streamed(["never"]));
    const events = await collect(client.stream({ messages: USER }));
    expect(events[0]).toEqual({ type: "delta", text: "partial " });
    expect(events.at(-1)?.type).toBe("error");
    expect(server.requests).toHaveLength(1);
    expect(audit.events[0]?.payload).toMatchObject({ attempts: 1, outcome: "invalid_reply" });
  });

  test("a stream cut off by the timeout ends with an error, not a partial reply", async () => {
    const { server, client, outcomes } = setup({ timeoutMs: 100 });
    server.script(stalled(["partial "]));
    const events = await collect(client.stream({ messages: USER }));
    expect(events).toMatchObject([
      { type: "delta", text: "partial " },
      { type: "error", error: { code: "INTERNAL_MODEL_UNAVAILABLE" } },
    ]);
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["timeout"]);
  });

  test("the caller's signal cuts a stream off as a cancel", async () => {
    const { server, client, outcomes } = setup();
    server.script(stalled(["partial "]));
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const events = await collect(client.stream({ messages: USER, signal: controller.signal }));
    expect(events.at(-1)).toMatchObject({ type: "error", error: { code: "USER_CANCELLED" } });
    expect(outcomes()).toEqual(["cancelled"]);
  });

  test("a refused endpoint yields one error event", async () => {
    const { server, client } = setup({ env: { ALL_PROXY: "socks5://proxy.example.com" } });
    const events = await collect(client.stream({ messages: USER }));
    expect(events).toMatchObject([
      { type: "error", error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } },
    ]);
    expect(server.requests).toHaveLength(0);
  });

  test("leaving the loop early cancels the call, which is still audited", async () => {
    const { server, client, outcomes } = setup();
    server.script(streamed(Array.from({ length: 50 }, (_, n) => `part ${n} `)));
    for await (const event of client.stream({ messages: USER })) {
      expect(event.type).toBe("delta");
      break;
    }
    for (let wait = 0; wait < 50 && outcomes().length === 0; wait += 1) await Bun.sleep(5);
    expect(outcomes()).toHaveLength(1);
  });
});
