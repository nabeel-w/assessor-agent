import { describe, expect, test } from "bun:test";
import { ApiKeySource, type ModelEndpoint, ModelEndpointUrl } from "@aa/core";
import { baselineConfig, withRole } from "#src/model/config.ts";
import { askInitModel, type InitModelContext } from "#src/model/init-choice.ts";
import { nonInteractivePrompter } from "#src/prompt/prompter.ts";
import { scriptedPrompter } from "./engagement-support.ts";

const LOCAL = ModelEndpointUrl.parse("http://127.0.0.1:8080/v1");
const hosted: ModelEndpoint = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1/",
  model: "gpt-4.1-mini",
  apiKey: ApiKeySource.parse({ from: "env", variable: "OPENAI_API_KEY" }),
};
const local: ModelEndpoint = { ...baselineConfig(LOCAL).chat, model: "synthetic" };

describe("withRole: what --allow-hosted is recorded for", () => {
  test("a hosted role takes this command's --allow-hosted, and only that", () => {
    expect(withRole(baselineConfig(LOCAL), "chat", hosted, true).allowHosted).toBe(true);
    const allowed = withRole(baselineConfig(LOCAL), "chat", hosted, true);
    expect(withRole(allowed, "chat", hosted, false).allowHosted).toBe(false);
  });

  test("a local role keeps it only while the other role stays hosted", () => {
    const allowed = withRole(baselineConfig(LOCAL), "chat", hosted, true);
    expect(withRole(allowed, "embeddings", local, false).allowHosted).toBe(true);
    expect(withRole(allowed, "chat", local, false).allowHosted).toBe(false);
    expect(withRole(baselineConfig(LOCAL), "chat", local, true).allowHosted).toBe(false);
  });
});

describe("the init wizard's chat model question", () => {
  const context = (
    classification: "NC" | "P",
    answers: (string | boolean)[],
    env: Record<string, string> = {},
  ) => {
    const prompter = scriptedPrompter(answers);
    const lines: string[] = [];
    const ctx: InitModelContext = {
      classification,
      endpoint: LOCAL,
      insecureLan: false,
      prompter,
      env,
      warn: (line) => void lines.push(line),
    };
    return { ctx, prompter, lines };
  };

  test("is not asked for a classified engagement: the local server is kept", async () => {
    const { ctx, prompter } = context("P", []);
    expect(await askInitModel({}, ctx)).toEqual({ ok: true, value: null });
    expect(prompter.asked).toEqual([]);
  });

  test("offers local (the default) or hosted on an NC engagement", async () => {
    const kept = context("NC", ["local"]);
    expect(await askInitModel({}, kept.ctx)).toEqual({ ok: true, value: null });
    expect(kept.prompter.asked).toEqual(["Chat model"]);

    const answers = ["anthropic", "claude-synthetic", "env", "ANTHROPIC_API_KEY"];
    const { ctx, prompter, lines } = context("NC", answers, { ANTHROPIC_API_KEY: "set" });
    const chosen = await askInitModel({ allowHosted: true }, ctx);
    if (!chosen.ok || chosen.value === null) throw new Error("no hosted choice");
    // No embeddings question: Anthropic has no embeddings endpoint.
    expect(prompter.asked).toEqual([
      "Chat model",
      "Model name",
      "Where is the API key?",
      "Name of the environment variable that holds the key",
    ]);
    expect(chosen.value.config.chat).toMatchObject({
      provider: "anthropic",
      apiKey: { from: "env", variable: "ANTHROPIC_API_KEY" },
    });
    expect(chosen.value.config.embeddings.provider).toBe("llama-cpp");
    // The hosted warning waits until the engagement is made (#122).
    expect(chosen.value.hosted).toEqual(["chat"]);
    expect(lines.join("")).not.toContain("hosted model provider");
    expect(lines.join("")).not.toContain("is not set");
  });

  test("a hosted pick is asked about first, and no keeps the local server", async () => {
    const { ctx, prompter, lines } = context("NC", ["openai", false]);
    expect(await askInitModel({}, ctx)).toEqual({ ok: true, value: null });
    expect(prompter.asked).toEqual([
      "Chat model",
      "Allow the hosted service api.openai.com for this engagement?",
    ]);
    expect(lines.join("")).toContain("the local model server is kept");
  });

  test("yes allows it, any variable can hold the key, and embeddings can use the same provider", async () => {
    const answers = [
      "gemini",
      true,
      "gemini-synthetic",
      "env",
      "MY_GEMINI_KEY",
      "same",
      "gemini-embedding-synthetic",
    ];
    const { ctx, prompter, lines } = context("NC", answers);
    const chosen = await askInitModel({}, ctx);
    if (!chosen.ok || chosen.value === null) throw new Error("no hosted choice");
    expect(prompter.asked.slice(-2)).toEqual(["Search embeddings", "Embeddings model name"]);
    const key = { from: "env", variable: "MY_GEMINI_KEY" };
    expect(chosen.value.config).toMatchObject({
      allowHosted: true,
      chat: { provider: "gemini", model: "gemini-synthetic", apiKey: key },
      embeddings: { provider: "gemini", model: "gemini-embedding-synthetic", apiKey: key },
    });
    expect(chosen.value.hosted).toEqual(["chat", "embeddings"]);
    expect(lines.join("")).not.toContain("hosted model provider");
    expect(lines.join("")).toContain("MY_GEMINI_KEY is not set in this shell");
  });

  test("with no terminal, a hosted provider without --allow-hosted is refused with exit 2", async () => {
    const { ctx } = context("NC", []);
    const options = { provider: "openai", model: "gpt-synthetic" } as const;
    const refused = await askInitModel(options, { ...ctx, prompter: nonInteractivePrompter });
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "SECURITY_HOSTED_PROVIDER_REFUSED" },
    });
  });
});
