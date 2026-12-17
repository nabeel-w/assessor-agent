import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { z } from "zod";
import { REPLY_CUT_OFF, REPLY_EMPTY, REPLY_OFF_SCHEMA } from "#src/failure.ts";
import { unfenced } from "#src/structured.ts";
import { setup, USER } from "./client-fixture.ts";
import { completion } from "./mock-server.ts";

const Verdict = z.strictObject({
  outcome: z.enum(["Effective", "Ineffective"]),
  spans: z.array(z.string()).min(1),
});
const GOOD = JSON.stringify({ outcome: "Effective", spans: ["span-1"] });

describe("a structured reply that cannot be used says why", () => {
  test("a reply cut off at the length limit fails at once, with no repair turn", async () => {
    const { server, client, outcomes } = setup({}, "openai-compatible");
    server.script(completion('{"outcome":"Eff', { finishReason: "length" }), completion(GOOD));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_CUT_OFF });
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["invalid_reply"]);
  });

  test("a repair turn cut off at the length limit is named as such", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion("not json"), completion("{", { finishReason: "length" }));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_CUT_OFF });
  });

  test("two empty replies are named as replies with no text", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion(null), completion("  "));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_EMPTY });
    expect(server.requests).toHaveLength(2);
  });

  test("two replies off the schema are named as such", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion("not json"), completion('{"outcome":"Effective"}'));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toEqual({ ok: false, error: REPLY_OFF_SCHEMA });
  });

  test("no reason holds the model's words", () => {
    for (const error of [REPLY_CUT_OFF, REPLY_EMPTY, REPLY_OFF_SCHEMA]) {
      expect(error.code).toBe("INTERNAL_MODEL_REPLY_INVALID");
      expect(error.message).not.toContain("Eff");
    }
  });
});

describe("a reasoning model's thinking left in the reply text", () => {
  test("is dropped before the reply is parsed", async () => {
    const { server, client } = setup({}, "openai-compatible");
    server.script(completion(`<think>Weigh the evidence first.</think>\n${GOOD}`));
    const reply = await client.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { outcome: "Effective" } } });
    expect(server.requests).toHaveLength(1);
  });

  test("is dropped before a code fence too, and only when it leads", () => {
    expect(unfenced(`<think>x</think>\n\`\`\`json\n${GOOD}\n\`\`\``)).toBe(GOOD);
    expect(unfenced(`${GOOD}<think>x</think>`)).toBe(`${GOOD}<think>x</think>`);
  });

  test("property: any leading thinking block is dropped", () => {
    const thinking = fc.string().filter((text) => !text.includes("</think>"));
    fc.assert(
      fc.property(thinking, (text) => {
        expect(unfenced(`<think>${text}</think>${GOOD}`)).toBe(GOOD);
      }),
    );
  });
});
