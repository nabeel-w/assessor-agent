import { afterAll, describe, expect, test } from "bun:test";
import { ApiKey } from "@aa/core";
import fc from "fast-check";
import { type EndpointPolicy, listModels, MAX_LISTED_MODELS, modelNamesOf } from "#src/index.ts";

const POLICY: EndpointPolicy = { classification: "P", allowHosted: false, insecureLan: false };
const LOCAL = { provider: "openai-compatible" as const };

const seen: { path: string; auth: string | null }[] = [];
let reply: () => Response = () => Response.json({ data: [] });
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    seen.push({ path: new URL(request.url).pathname, auth: request.headers.get("authorization") });
    return reply();
  },
});
const baseUrl = `http://127.0.0.1:${server.port ?? 0}/v1`;
afterAll(() => server.stop(true));

describe("modelNamesOf", () => {
  test("reads the OpenAI shape, Gemini's models/ prefix and Ollama's native shape", () => {
    expect(modelNamesOf({ data: [{ id: "gpt-b" }, { id: "gpt-a" }, { id: "gpt-a" }] })).toEqual([
      "gpt-a",
      "gpt-b",
    ]);
    expect(modelNamesOf({ data: [{ id: "models/gemini-2.5-pro" }] })).toEqual(["gemini-2.5-pro"]);
    expect(modelNamesOf({ models: [{ name: "qwen3:32b" }] })).toEqual(["qwen3:32b"]);
  });

  test("drops what is not a model name and never throws on any body", () => {
    expect(modelNamesOf({ data: [{ id: "bad name\n" }, { id: 4 }, null, "x"] })).toEqual([]);
    fc.assert(
      fc.property(fc.jsonValue(), (body) => {
        const names = modelNamesOf(body);
        expect(names.length).toBeLessThanOrEqual(MAX_LISTED_MODELS);
      }),
    );
  });

  test("cuts a very long listing", () => {
    const data = Array.from({ length: MAX_LISTED_MODELS + 50 }, (_, i) => ({ id: `m-${i}` }));
    expect(modelNamesOf({ data })).toHaveLength(MAX_LISTED_MODELS);
  });
});

describe("listModels", () => {
  test("asks GET models, with the key in the auth header only when one is given", async () => {
    reply = () => Response.json({ data: [{ id: "local-a" }] });
    expect(
      await listModels({ ...LOCAL, baseUrl }, { policy: POLICY, env: {}, apiKey: null }),
    ).toEqual({
      ok: true,
      value: ["local-a"],
    });
    expect(seen.at(-1)).toEqual({ path: "/v1/models", auth: null });
    const key = ApiKey.from("sk-test-123456");
    if (!key.ok) throw new Error("key");
    await listModels({ ...LOCAL, baseUrl }, { policy: POLICY, env: {}, apiKey: key.value });
    expect(seen.at(-1)?.auth).toBe("Bearer sk-test-123456");
  });

  test("reports a refusal and an unreadable body as errors", async () => {
    reply = () => new Response("no", { status: 401 });
    const refused = await listModels(
      { ...LOCAL, baseUrl },
      { policy: POLICY, env: {}, apiKey: null },
    );
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.message).toContain("HTTP 401");
    reply = () => new Response("not json");
    const unreadable = await listModels(
      { ...LOCAL, baseUrl },
      { policy: POLICY, env: {}, apiKey: null },
    );
    expect(unreadable.ok).toBe(false);
  });

  test("checks the allow-list first: a hosted endpoint on a P engagement is refused", async () => {
    const before = seen.length;
    const listed = await listModels(
      { provider: "openai", baseUrl: "https://api.openai.com/v1" },
      { policy: POLICY, env: {}, apiKey: null },
    );
    expect(listed.ok).toBe(false);
    if (!listed.ok) expect(listed.error.code).toStartWith("SECURITY_");
    expect(seen.length).toBe(before);
  });
});
