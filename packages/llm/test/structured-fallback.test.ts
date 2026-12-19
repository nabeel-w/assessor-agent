import { describe, expect, test } from "bun:test";
import type { OpenAI } from "openai/client";
import { z } from "zod";
import { REQUEST_REFUSED, SCHEMA_REQUEST_REFUSED } from "#src/failure.ts";
import { streamAttempt } from "#src/stream.ts";
import { jsonOnlyInstruction } from "#src/structured.ts";
import { jsonSchemaOf } from "#src/wire.ts";
import { setup, USER } from "./client-fixture.ts";
import { completion, status } from "./mock-server.ts";

/**
 * #120: a server marked as honouring `response_format: json_schema` (every local server id) that
 * refuses it with HTTP 400 is asked once more with the schema as a JSON-only instruction.
 * #121: a stream that sent its finish reason is a whole reply, even if the signal aborts after.
 */

const Verdict = z.strictObject({ outcome: z.enum(["Effective", "Ineffective"]) });
const GOOD = '{"outcome":"Effective"}';
const BAD = '{"outcome":"Probably"}';

type Body = { response_format?: unknown; messages: { role: string; content: string }[] };
const bodies = (server: { requests: { body: unknown }[] }) =>
  server.requests.map((request) => request.body as Body);

describe("HTTP 400 to a json_schema request (#120)", () => {
  test("is asked once more with the JSON-only instruction, and that reply is used", async () => {
    const { server, client, outcomes } = setup({}, "llama-cpp");
    server.script(status(400), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { outcome: "Effective" } } });
    const [first, second] = bodies(server);
    expect(first).toHaveProperty("response_format");
    expect(second).not.toHaveProperty("response_format");
    expect(second?.messages[0]).toEqual({
      role: "system",
      content: jsonOnlyInstruction(jsonSchemaOf(Verdict)),
    });
    expect(outcomes()).toEqual(["http_error", "ok"]);
  });

  test("keeps the instruction for the repair turn", async () => {
    const { server, client, outcomes } = setup({}, "llama-cpp");
    server.script(status(400), completion(BAD), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply.ok).toBe(true);
    expect(bodies(server).map((body) => "response_format" in body)).toEqual([true, false, false]);
    expect(outcomes()).toEqual(["http_error", "invalid_reply", "ok"]);
  });

  test("names both refusals when the instruction is refused too", async () => {
    const { server, client } = setup({}, "llama-cpp");
    server.script(status(400), status(400));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: SCHEMA_REQUEST_REFUSED });
    expect(server.requests).toHaveLength(2);
  });

  test("is not retried for a provider already on the instruction, or a plain chat", async () => {
    const instructed = setup({}, "openai-compatible");
    instructed.server.script(status(400), completion(GOOD));
    const refused = await instructed.client.chat({ messages: USER, schema: Verdict });
    expect(refused).toEqual({ ok: false, error: REQUEST_REFUSED });
    expect(instructed.server.requests).toHaveLength(1);

    const plain = setup({}, "llama-cpp");
    plain.server.script(status(400), completion("ok"));
    expect(await plain.client.chat({ messages: USER })).toEqual({
      ok: false,
      error: REQUEST_REFUSED,
    });
    expect(plain.server.requests).toHaveLength(1);
  });

  test("another status is not a reason to drop json_schema", async () => {
    const { server, client } = setup({}, "llama-cpp");
    server.script(status(404), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: false, error: { code: "USER_NOT_FOUND" } });
    expect(server.requests).toHaveLength(1);
  });
});

/** A stand-in client whose stream aborts `stop` after `chunks` and before it ends. */
function abortingClient(chunks: readonly unknown[], stop: AbortController): OpenAI {
  async function* stream() {
    for (const chunk of chunks) yield chunk;
    stop.abort();
  }
  const create = () => Promise.resolve(stream());
  return { chat: { completions: { create } } } as unknown as OpenAI;
}

const delta = (content: string | null, finish: string | null) => ({
  choices: [{ delta: content === null ? {} : { content }, finish_reason: finish }],
});

describe("a stream whose signal aborts after its last chunk (#121)", () => {
  const attempt = (chunks: readonly unknown[]) => {
    const stop = new AbortController();
    const emitted: string[] = [];
    const run = streamAttempt(
      abortingClient(chunks, stop),
      { model: "m", messages: [] },
      stop.signal,
      { emitted: false },
      (text) => emitted.push(text),
    );
    return { run, emitted };
  };

  test("is a whole reply once the finish reason came", async () => {
    const { run } = attempt([delta("O", null), delta("K", null), delta(null, "stop")]);
    expect((await run).reply).toMatchObject({ content: "OK", finishReason: "stop" });
  });

  test("is cut off when no finish reason came", async () => {
    const { run, emitted } = attempt([delta("O", null)]);
    await expect(run).rejects.toThrow();
    expect(emitted).toEqual(["O"]);
  });
});
