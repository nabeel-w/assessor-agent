import { describe, expect, test } from "bun:test";
import type { LlmMessage, ModelProvider } from "@aa/core";
import fc from "fast-check";
import { z } from "zod";
import { jsonOnlyInstruction, unfenced, withInstruction } from "#src/structured.ts";
import { jsonSchemaOf } from "#src/wire.ts";
import { setup, USER } from "./client-fixture.ts";
import { completion } from "./mock-server.ts";

const Verdict = z.strictObject({
  outcome: z.enum(["Effective", "Ineffective"]),
  spans: z.array(z.string()).min(1),
});
const GOOD = JSON.stringify({ outcome: "Effective", spans: ["span-1"] });
const BAD = JSON.stringify({ outcome: "Probably fine", spans: [] });
const SYSTEM: LlmMessage = { role: "system", content: "You assess synthetic controls." };

/**
 * A client on a loopback mock server as `provider`: `llama-cpp` honours `json_schema`,
 * `openai-compatible` does not, so it takes the JSON-only instruction.
 */
const client = (provider: ModelProvider) => setup({}, provider);

const goldenFile = (name: string) => Bun.file(new URL(`fixtures/${name}`, import.meta.url));

describe.each([
  ["llama-cpp", "structured-json-schema.golden.json"],
  ["openai-compatible", "structured-instruction.golden.json"],
] as const)("golden: structured output for %s", (provider, golden) => {
  test("the first request and its repair turn match the golden bodies", async () => {
    const { server, client: llm, outcomes } = client(provider);
    server.script(completion(BAD), completion(GOOD));
    const reply = await llm.chat({ messages: [SYSTEM, ...USER], schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { outcome: "Effective" } } });
    expect(server.requests.map((request) => request.body)).toEqual(await goldenFile(golden).json());
    expect(outcomes()).toEqual(["invalid_reply", "ok"]);
  });
});

describe("JSON-only instruction path", () => {
  test("adds a system message when the caller sent none, and no response_format", async () => {
    const { server, client: llm } = client("openai-compatible");
    server.script(completion(GOOD));
    expect((await llm.chat({ messages: USER, schema: Verdict })).ok).toBe(true);
    const body = server.requests[0]?.body as Record<string, unknown>;
    expect(body).not.toHaveProperty("response_format");
    expect(body.messages).toEqual([
      { role: "system", content: jsonOnlyInstruction(jsonSchemaOf(Verdict)) },
      ...USER,
    ]);
  });

  test("a reply in a Markdown code fence parses without a repair turn", async () => {
    const { server, client: llm, outcomes } = client("openai-compatible");
    server.script(completion(`\`\`\`json\n${GOOD}\n\`\`\``));
    const reply = await llm.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: true, value: { output: { spans: ["span-1"] } } });
    expect(server.requests).toHaveLength(1);
    expect(outcomes()).toEqual(["ok"]);
  });

  test("a second failure is recorded and returned as an invalid reply", async () => {
    const { server, client: llm, outcomes, audit } = client("openai-compatible");
    server.script(completion("Sure! Here it is."), completion(BAD), completion(GOOD));
    const reply = await llm.chat({ messages: USER, schema: Verdict });
    expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_REPLY_INVALID" } });
    expect(server.requests).toHaveLength(2);
    expect(outcomes()).toEqual(["invalid_reply", "invalid_reply"]);
    expect(audit.events.map((event) => event.payload)).toMatchObject([
      { repair: false },
      { repair: true },
    ]);
  });

  test("a plain chat (no schema) carries no instruction", async () => {
    const { server, client: llm } = client("openai-compatible");
    server.script(completion("ok"));
    expect((await llm.chat({ messages: USER })).ok).toBe(true);
    expect(server.requests[0]?.body).toMatchObject({ messages: USER });
  });
});

describe("instruction helpers", () => {
  test("the instruction is appended to a leading system message, keeping one", () => {
    const merged = withInstruction([SYSTEM, ...USER, SYSTEM], "Only JSON.");
    expect(merged).toEqual([
      { role: "system", content: `${SYSTEM.content}\n\nOnly JSON.` },
      ...USER,
      SYSTEM,
    ]);
  });

  test("unfenced removes one surrounding code fence, whatever its language tag", () => {
    fc.assert(
      fc.property(
        fc.jsonValue(),
        fc.constantFrom("", "json", "JSON", "json5", "jsonc", "application/json"),
        (value, lang) => {
          const text = JSON.stringify(value);
          expect(unfenced(`\`\`\`${lang}\n${text}\n\`\`\`\n`)).toBe(text);
          expect(unfenced(text)).toBe(text);
        },
      ),
    );
  });

  test("unfenced takes the one fenced block after a lead-in sentence (#120)", () => {
    expect(unfenced('Here it is:\n```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(unfenced('Here: ```jsonc\n{"a":1}\n```\nDone.')).toBe('{"a":1}');
    // Two blocks, or a reply that is itself JSON quoting a fence, are left for the schema.
    const two = 'A:\n```json\n{"a":1}\n```\nB:\n```json\n{"b":2}\n```';
    expect(unfenced(two)).toBe(two);
    const quoting = JSON.stringify({ note: 'see\n```json\n{"a":1}\n```' });
    expect(unfenced(quoting)).toBe(quoting);
    expect(unfenced("Sure! Here it is.")).toBe("Sure! Here it is.");
  });

  test("the instruction leaves out the schema's $schema dialect URI (#120)", () => {
    const schema = jsonSchemaOf(Verdict);
    expect(schema).toHaveProperty("$schema");
    const instruction = jsonOnlyInstruction(schema);
    expect(instruction).not.toContain("$schema");
    const { $schema: _dialect, ...rest } = schema;
    expect(instruction).toContain(JSON.stringify(rest));
  });
});
