import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { ApiKey, ModelConfigReport, ModelKeyForgetReport, ModelTestReport } from "@aa/core";
import { apiKeyEntryName, storeApiKey } from "@aa/llm";
import { embeddings, type MockModelServer, mockModelServer, status } from "@aa/llm/testing";
import { auditTrail, jsonErrorCode, NAME, newWorld, type World } from "./engagement-support.ts";

/** A synthetic hosted-provider key (guardrail 6): it must reach no output or audit entry. */
const SYNTHETIC_KEY = "sk-synthetic-p11-forget-key-0000";

let server: MockModelServer;
beforeEach(() => {
  server = mockModelServer();
});
afterEach(() => server.stop());

async function engagementOf(world: World, ...args: string[]): Promise<string> {
  const created = await world.run(["init", "--name", NAME, "--json", ...args]);
  if (created.code !== 0) throw new Error(`aa init failed: ${created.stdout}${created.stderr}`);
  return JSON.parse(created.stdout).engagementId as string;
}

describe("aa model test --role embeddings (#122)", () => {
  test("embeds one synthetic text and reports the vector length", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "P");
    const local = ["--provider", "llama-cpp", "--base-url", server.baseUrl, "--model", "embed"];
    const set = await world.run([
      "model",
      "set",
      "--engagement",
      id,
      "--role",
      "embeddings",
      ...local,
    ]);
    expect(set.code).toBe(0);
    server.script(embeddings());
    const run = await world.run([
      "model",
      "test",
      "--engagement",
      id,
      "--role",
      "embeddings",
      "--json",
    ]);
    expect(run.code).toBe(0);
    const report = ModelTestReport.parse(JSON.parse(run.stdout));
    expect(report).toMatchObject({ role: "embeddings", model: "embed", dimensions: 8 });
    expect(server.requests.map((request) => request.path)).toEqual(["/v1/embeddings"]);
    expect(JSON.stringify(server.requests[0]?.body)).not.toContain(NAME);
  });

  test("before any aa model set, a failed call says how to name the model", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "P", "--endpoint", server.baseUrl);
    server.script(status(404));
    const run = await world.run(["model", "test", "--engagement", id, "--json"]);
    expect(jsonErrorCode(run)).toBe("USER_NOT_FOUND");
    expect(run.stdout).toContain("aa model set --provider ollama --model <name>");
    const text = await world.run(["model", "list", "--engagement", id]);
    expect(text.stdout).toContain("only llama.cpp accepts");
  });
});

describe("aa model forget-key (#128)", () => {
  test("removes the role's keychain key, audits it first and never shows the key", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "--class", "NC");
    const openai = ["--provider", "openai", "--model", "gpt-4.1-mini", "--allow-hosted"];
    const set = await world.run(["model", "set", "--engagement", id, ...openai, "--json"]);
    const { chat } = ModelConfigReport.parse(JSON.parse(set.stdout)).config;
    const key = ApiKey.from(SYNTHETIC_KEY);
    if (!key.ok) throw new Error("synthetic key refused");
    expect((await storeApiKey(world.keyStore, chat, key.value)).ok).toBe(true);

    const forget = ["model", "forget-key", "--engagement", id, "--json"];
    const first = await world.run(forget);
    expect(first.code).toBe(0);
    expect(ModelKeyForgetReport.parse(JSON.parse(first.stdout))).toMatchObject({
      engagementId: id,
      role: "chat",
      provider: "openai",
      host: "api.openai.com",
      removed: true,
    });
    const entry = apiKeyEntryName(chat);
    if (!entry.ok) throw new Error("no entry name");
    expect(await world.keyStore.get(entry.value)).toEqual({ ok: true, value: null });

    const again = await world.run(forget);
    expect(ModelKeyForgetReport.parse(JSON.parse(again.stdout)).removed).toBe(false);
    const text = await world.run(["model", "forget-key", "--engagement", id]);
    expect(text.stdout).toContain("nothing was removed");

    const trail = await auditTrail(world, id);
    const forgotten = trail.filter((e) => e.action === "model.key_forgotten");
    expect(forgotten.map((e) => e.payload)).toEqual([
      { role: "chat", provider: "openai" },
      { role: "chat", provider: "openai" },
      { role: "chat", provider: "openai" },
    ]);
    for (const run of [first, again, text]) {
      expect(`${run.stdout}${run.stderr}`).not.toContain(SYNTHETIC_KEY);
    }
    expect(JSON.stringify(trail)).not.toContain(SYNTHETIC_KEY);
  });
});
