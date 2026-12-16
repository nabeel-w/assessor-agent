import { beforeAll, describe, expect, test } from "bun:test";
import { z } from "zod";
import { collect, connect, USER } from "./client-fixture.ts";
import { localEndpoint } from "./mock-server.ts";

/**
 * Contract tests of the `LlmPort` adapter against a real llama.cpp `llama-server` (issue #110,
 * P5-T1). The workflow `.github/workflows/llm-contract.yml` starts a pinned build with a pinned
 * small model on 127.0.0.1 and sets `AA_LLAMA_SERVER_URL` to its `/v1` base URL. Without that
 * variable every test here is skipped, so `bun run verify` stays offline. Prompts are synthetic.
 */
const BASE_URL = process.env.AA_LLAMA_SERVER_URL;
/**
 * A second llama-server on the same pinned model, started with `--embeddings --pooling mean` (a
 * server started for embeddings serves no chat), at its `/v1` base URL. Without it the
 * embeddings tests are skipped.
 */
const EMBED_URL = process.env.AA_LLAMA_EMBED_URL;

/** The model name the workflow serves the model under (`llama-server --alias`). */
const MODEL = "aa-contract";

/** A small model on a CI runner is slow; each test may take this long. */
const SLOW_MS = 120_000;

const client = (overrides: Parameters<typeof connect>[1] = {}) =>
  connect({ ...localEndpoint(BASE_URL ?? ""), model: MODEL }, overrides);

const SHORT = { maxTokens: 64 } as const;

/** A request that makes the model write for a long time, for the timeout and cancel tests. */
const LONG = {
  messages: [{ role: "user" as const, content: "Count from 1 to 1000, one number per line." }],
  maxTokens: 512,
};

describe.skipIf(BASE_URL === undefined)("llama-server contract", () => {
  beforeAll(async () => {
    const health = await fetch(new URL("/health", BASE_URL));
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok" });
  });

  test(
    "a chat completion maps the reply and audits the server's model and version",
    async () => {
      const { client: port, audit } = client();
      const reply = await port.chat({ messages: USER, ...SHORT });
      if (!reply.ok) throw new Error(`chat failed: ${reply.error.message}`);
      expect(reply.value.content?.length ?? 0).toBeGreaterThan(0);
      expect(reply.value.toolCalls).toEqual([]);
      expect(["stop", "length"]).toContain(reply.value.finishReason);
      expect(reply.value.promptTokens).toBeGreaterThan(0);
      expect(reply.value.completionTokens).toBeGreaterThan(0);
      expect(audit.events).toHaveLength(1);
      const payload = audit.events[0]?.payload as Record<string, unknown>;
      expect(payload).toMatchObject({
        operation: "chat",
        provider: "llama-cpp",
        model: MODEL,
        attempts: 1,
        outcome: "ok",
        promptTokens: reply.value.promptTokens,
        completionTokens: reply.value.completionTokens,
      });
      expect(typeof payload.serverModel).toBe("string");
      expect(typeof payload.serverVersion).toBe("string");
    },
    SLOW_MS,
  );

  test(
    "json_schema structured output parses with the zod schema on the first try",
    async () => {
      const Finding = z.strictObject({
        control: z.string().min(1),
        outcome: z.enum(["Effective", "Ineffective", "Not assessed"]),
        spans: z.array(z.string()).min(1).max(3),
        reviewed: z.boolean(),
      });
      const { client: port, audit } = client();
      const messages = [
        {
          role: "user" as const,
          content:
            "Synthetic control ISM-0001 requires patching within two weeks. Span s-1 says patches " +
            "were applied in ten days. Give a finding as JSON.",
        },
      ];
      const reply = await port.chat({ messages, schema: Finding, maxTokens: 256 });
      if (!reply.ok) throw new Error(`structured chat failed: ${reply.error.message}`);
      expect(Finding.parse(reply.value.output)).toEqual(reply.value.output);
      expect(audit.events.map((event) => event.payload)).toMatchObject([
        { repair: false, outcome: "ok" },
      ]);
    },
    SLOW_MS,
  );

  test(
    "a reply the zod schema refuses gets one repair turn, then is a recorded failure",
    async () => {
      // JSON Schema cannot carry the refinement, so the server's grammar lets any word through
      // and zod refuses it both times: the repair turn runs against the real server.
      const Unreachable = z.strictObject({
        word: z.string().refine((word) => word === "synthetic-never-written"),
      });
      const { client: port, audit, outcomes } = client();
      const reply = await port.chat({ messages: USER, schema: Unreachable, ...SHORT });
      expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_REPLY_INVALID" } });
      expect(outcomes()).toEqual(["invalid_reply", "invalid_reply"]);
      expect(audit.events.map((event) => event.payload)).toMatchObject([
        { repair: false },
        { repair: true },
      ]);
    },
    SLOW_MS,
  );

  test(
    "offered tools come back as tool calls with JSON arguments",
    async () => {
      const input = z.strictObject({ id: z.string() });
      const { client: port } = client();
      const reply = await port.chat({
        messages: [
          { role: "system", content: "You answer only by calling the tools you are given." },
          { role: "user", content: "Look up the synthetic control with id ISM-0001." },
        ],
        tools: [{ name: "get_control", description: "Get one control by its id.", input }],
        maxTokens: 128,
      });
      if (!reply.ok) throw new Error(`tool chat failed: ${reply.error.message}`);
      expect(reply.value.finishReason).toBe("tool_calls");
      const [call] = reply.value.toolCalls;
      expect(call?.name).toBe("get_control");
      expect(input.safeParse(JSON.parse(call?.arguments ?? "")).success).toBe(true);
    },
    SLOW_MS,
  );

  test(
    "a stream's deltas add up to the final reply, which carries usage",
    async () => {
      const { client: port, audit } = client();
      const events = await collect(port.stream({ messages: USER, ...SHORT }));
      const done = events.at(-1);
      if (done?.type !== "done") throw new Error(`stream ended with ${JSON.stringify(done)}`);
      const text = events.flatMap((event) => (event.type === "delta" ? [event.text] : []));
      expect(text.length).toBeGreaterThan(0);
      expect(text.join("")).toBe(done.reply.content ?? "");
      expect(done.reply.promptTokens).toBeGreaterThan(0);
      expect(done.reply.completionTokens).toBeGreaterThan(0);
      expect(audit.events[0]?.payload).toMatchObject({ operation: "stream", outcome: "ok" });
    },
    SLOW_MS,
  );

  test(
    "a call slower than the timeout is reported, not retried",
    async () => {
      const { client: port, outcomes } = client({ timeoutMs: 200 });
      const reply = await port.chat(LONG);
      expect(reply).toMatchObject({ ok: false, error: { code: "INTERNAL_MODEL_UNAVAILABLE" } });
      expect(outcomes()).toEqual(["timeout"]);
    },
    SLOW_MS,
  );

  test(
    "a stream slower than the timeout ends with an error, not a partial reply",
    async () => {
      const { client: port, outcomes } = client({ timeoutMs: 500 });
      const events = await collect(port.stream(LONG));
      expect(events.at(-1)).toMatchObject({
        type: "error",
        error: { code: "INTERNAL_MODEL_UNAVAILABLE" },
      });
      expect(outcomes()).toEqual(["timeout"]);
    },
    SLOW_MS,
  );

  test(
    "the caller's signal cancels a call in flight",
    async () => {
      const { client: port, outcomes } = client();
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 200);
      const reply = await port.chat({ ...LONG, signal: controller.signal });
      expect(reply).toMatchObject({ ok: false, error: { code: "USER_CANCELLED" } });
      expect(outcomes()).toEqual(["cancelled"]);
    },
    SLOW_MS,
  );

  test(
    "leaving a stream early cancels it, and the call is still audited",
    async () => {
      const { client: port, outcomes } = client();
      for await (const event of port.stream(LONG)) {
        expect(event.type).toBe("delta");
        break;
      }
      for (let wait = 0; wait < 100 && outcomes().length === 0; wait += 1) await Bun.sleep(50);
      expect(outcomes()).toEqual(["cancelled"]);
    },
    SLOW_MS,
  );
});

describe.skipIf(EMBED_URL === undefined)("llama-server embeddings contract", () => {
  test(
    "embeds a batch into one finite vector per text, in order, and audits the call",
    async () => {
      const { client: port, audit } = connect(
        { ...localEndpoint(EMBED_URL ?? ""), model: MODEL },
        { role: "embeddings" },
      );
      const texts = [
        "Applications are patched within two weeks.",
        "Applications are patched within two weeks.",
        "Multi-factor authentication protects privileged accounts.",
      ];
      const reply = await port.embed({ texts });
      if (!reply.ok) throw new Error(`embed failed: ${reply.error.message}`);
      const [first, same, other] = reply.value.vectors;
      if (first === undefined || same === undefined || other === undefined) {
        throw new Error("expected three vectors");
      }
      expect(first.length).toBeGreaterThanOrEqual(64);
      expect(same.length).toBe(first.length);
      expect(other.length).toBe(first.length);
      expect(first.every(Number.isFinite)).toBe(true);
      const cosine = (a: Float32Array, b: Float32Array) => {
        let dot = 0;
        let na = 0;
        let nb = 0;
        a.forEach((value, i) => {
          const w = b[i] ?? 0;
          dot += value * w;
          na += value * value;
          nb += w * w;
        });
        return dot / Math.sqrt(na * nb);
      };
      // The same text embeds the same way; a different one does not.
      expect(cosine(first, same)).toBeGreaterThan(0.999);
      expect(cosine(first, other)).toBeLessThan(cosine(first, same));
      expect(audit.events.map((event) => event.payload)).toMatchObject([
        { role: "embeddings", operation: "embed", provider: "llama-cpp", outcome: "ok" },
      ]);
    },
    SLOW_MS,
  );
});
