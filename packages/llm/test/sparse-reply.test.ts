import { describe, expect, test } from "bun:test";
import type { LlmStreamEvent } from "@aa/core";
import fc from "fast-check";
import { z } from "zod";
import { WireChunk, WireReply } from "#src/wire.ts";
import { setup, USER } from "./client-fixture.ts";

/**
 * Replies as hosted endpoints send them: Gemini's OpenAI-compatible endpoint, and many other
 * OpenAI-compatible servers, leave out `system_fingerprint`, and some leave out `model` and
 * `usage`. Every one of the hosted evaluation runs failed on this before it was fixed.
 */

const CHOICE = {
  index: 0,
  finish_reason: "stop",
  message: { role: "assistant", content: "hello" },
};
const META = { model: "synthetic-model", system_fingerprint: "fp-synthetic", usage: null };

const json = (body: object) => () => Response.json(body);
const sse =
  (...chunks: object[]) =>
  () =>
    new Response(
      `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n`,
      {
        headers: { "content-type": "text/event-stream" },
      },
    );

describe("a reply with no server details", () => {
  test("chat reads it, and records the details as not reported", async () => {
    const { server, client, audit } = setup();
    server.script(json({ id: "x", object: "chat.completion", choices: [CHOICE] }));
    const reply = await client.chat({ messages: USER });
    expect(reply).toMatchObject({ ok: true, value: { content: "hello", promptTokens: null } });
    expect(audit.events[0]?.payload).toMatchObject({
      outcome: "ok",
      serverModel: null,
      serverVersion: null,
    });
  });

  test("a structured chat reads it", async () => {
    const { server, client } = setup();
    const content = JSON.stringify({ answer: "yes" });
    server.script(json({ choices: [{ ...CHOICE, message: { role: "assistant", content } }] }));
    const reply = await client.chat({
      messages: USER,
      schema: z.strictObject({ answer: z.string() }),
    });
    expect(reply).toMatchObject({ ok: true, value: { output: { answer: "yes" } } });
  });

  test("a stream reads it", async () => {
    const { server, client } = setup();
    const delta = (content: string, finish: string | null) => ({
      choices: [{ index: 0, delta: { content }, finish_reason: finish }],
    });
    server.script(sse(delta("hel", null), delta("lo", "stop")));
    const events: LlmStreamEvent[] = [];
    for await (const event of client.stream({ messages: USER })) events.push(event);
    expect(events.at(-1)).toMatchObject({ type: "done", reply: { content: "hello" } });
  });

  test("property: any of the server details may be missing", () => {
    const keys = fc.subarray(Object.keys(META) as (keyof typeof META)[]);
    fc.assert(
      fc.property(keys, (kept) => {
        const meta = Object.fromEntries(kept.map((key) => [key, META[key]]));
        expect(WireReply.safeParse({ ...meta, choices: [CHOICE] }).success).toBe(true);
        expect(WireChunk.safeParse({ ...meta, choices: [] }).success).toBe(true);
      }),
    );
  });
});
