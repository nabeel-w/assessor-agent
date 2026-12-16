import { describe, expect, test } from "bun:test";
import { ModelConfigReport } from "@aa/core";
import { apiKeyEntryName } from "@aa/llm";
import { filesWithCanary } from "./canary-scan.ts";
import {
  jsonErrorCode,
  NAME,
  newWorld,
  scriptedPrompter,
  type World,
} from "./engagement-support.ts";

/** A synthetic hosted-provider key (guardrail 6): it must reach no output, file or audit entry. */
const SYNTHETIC_KEY = "sk-synthetic-a1t4-model-set-0000";

const OPENAI = ["--provider", "openai", "--model", "gpt-4.1-mini"];

async function engagementOf(world: World, classification: string) {
  const created = await world.run(["init", "--name", NAME, "--class", classification, "--json"]);
  if (created.code !== 0) throw new Error(`aa init failed: ${created.stdout}${created.stderr}`);
  return JSON.parse(created.stdout).engagementId as string;
}

async function listed(world: World, id: string): Promise<ModelConfigReport> {
  const run = await world.run(["model", "list", "--engagement", id, "--json"]);
  expect(run.code).toBe(0);
  return ModelConfigReport.parse(JSON.parse(run.stdout));
}

describe("aa model set and list (Amendment A1, A1-T4)", () => {
  test("a new engagement lists the local server aa init named, not yet configured", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "P");
    const report = await listed(world, id);
    expect(report).toMatchObject({ engagementId: id, classification: "P", configured: false });
    expect(report.hosted).toEqual([]);
    expect(report.config.chat).toEqual({
      provider: "llama-cpp",
      baseUrl: "http://127.0.0.1:8080/v1",
      model: "default",
      apiKey: { from: "none" },
    });
    const text = await world.run(["model", "list", "--engagement", id]);
    expect(text.stdout).toContain("not set yet");
  });

  test.each(["OS", "P", "S", "TS"])(
    "a hosted provider is refused with exit 2 for a %s engagement, --allow-hosted or not",
    async (classification) => {
      const world = await newWorld();
      const id = await engagementOf(world, classification);
      for (const extra of [[], ["--allow-hosted"]]) {
        const args = ["model", "set", "--engagement", id, ...OPENAI, ...extra, "--json"];
        const run = await world.run(args);
        expect(run.code).toBe(2);
        expect(jsonErrorCode(run)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
      }
      expect((await listed(world, id)).configured).toBe(false);
    },
  );

  test("on an NC engagement a hosted provider needs --allow-hosted, warns and is recorded", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "NC");
    const base = ["model", "set", "--engagement", id, ...OPENAI, "--json"];
    const refused = await world.run(base);
    expect(refused.code).toBe(2);
    expect(jsonErrorCode(refused)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");

    const set = await world.run([...base, "--allow-hosted"]);
    expect(set.code).toBe(0);
    expect(set.stderr).toContain("warning: hosted model provider for chat");
    const report = ModelConfigReport.parse(JSON.parse(set.stdout));
    expect(report).toMatchObject({ configured: true, hosted: ["chat"] });
    expect(report.config.allowHosted).toBe(true);
    // No terminal: the provider's usual variable, named in the config (never its value).
    expect(report.config.chat).toMatchObject({
      provider: "openai",
      baseUrl: "https://api.openai.com/v1/",
      model: "gpt-4.1-mini",
      apiKey: { from: "env", variable: "OPENAI_API_KEY" },
    });
    // Kept in the sealed audit log: the next unlock reads it back.
    expect(await listed(world, id)).toEqual(report);
    const text = await world.run(["model", "list", "--engagement", id]);
    expect(text.stdout).toContain("$OPENAI_API_KEY");
  });

  test("moving the hosted role back to a local server drops --allow-hosted", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "NC");
    await world.run(["model", "set", "--engagement", id, ...OPENAI, "--allow-hosted"]);
    const local = ["--provider", "ollama", "--model", "qwen3:32b"];
    const run = await world.run(["model", "set", "--engagement", id, ...local, "--json"]);
    expect(run.code).toBe(0);
    const report = ModelConfigReport.parse(JSON.parse(run.stdout));
    expect(report.config.chat).toMatchObject({ provider: "ollama", model: "qwen3:32b" });
    expect(report.config.allowHosted).toBe(false);
    expect(report.hosted).toEqual([]);
  });

  test("setup checks: no embeddings provider, a pinned id elsewhere, an AA_ variable", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "NC");
    const set = (...args: string[]) =>
      world.run(["model", "set", "--engagement", id, "--allow-hosted", "--json", ...args]);
    const anthropic = await set("--role", "embeddings", "--provider", "anthropic", "--model", "m");
    expect(jsonErrorCode(anthropic)).toBe("USER_INVALID_ARGUMENT");
    const elsewhere = await set(...OPENAI, "--base-url", "https://example.test/v1");
    expect(elsewhere.code).toBe(2);
    expect(jsonErrorCode(elsewhere)).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
    const ownVariable = await set(...OPENAI, "--key-env", "AA_PASSPHRASE_FILE");
    expect(jsonErrorCode(ownVariable)).toBe("USER_INVALID_ARGUMENT");
    const noUrl = await set("--provider", "openai-compatible", "--model", "m");
    expect(jsonErrorCode(noUrl)).toBe("USER_INVALID_ARGUMENT");
    expect((await listed(world, id)).configured).toBe(false);
  });

  test("a key typed at the terminal goes only to the OS keychain, bound to the endpoint", async () => {
    const world = await newWorld();
    const id = await engagementOf(world, "NC");
    const since = Date.now();
    const prompter = scriptedPrompter(["keychain", SYNTHETIC_KEY]);
    const args = ["model", "set", "--engagement", id, ...OPENAI, "--allow-hosted", "--json"];
    const run = await world.run(args, { prompter });
    expect(run.code).toBe(0);
    expect(prompter.asked).toEqual([
      "Where is the API key?",
      "API key (stored in the OS keychain)",
    ]);
    const report = ModelConfigReport.parse(JSON.parse(run.stdout));
    expect(report.config.chat.apiKey).toEqual({ from: "keychain" });
    const entry = apiKeyEntryName(report.config.chat);
    if (!entry.ok) throw new Error(entry.error.code);
    expect(await world.keyStore.get(entry.value)).toEqual({ ok: true, value: SYNTHETIC_KEY });
    expect(`${run.stdout}${run.stderr}`).not.toContain(SYNTHETIC_KEY);
    expect(await filesWithCanary([world.dataRoot], since, SYNTHETIC_KEY)).toEqual([]);
  });
});
