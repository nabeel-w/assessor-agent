import { describe, expect, test } from "bun:test";
import { ApiKeySource, type ModelEndpoint, ModelEndpointUrl } from "@aa/core";
import { baselineConfig, withRole } from "#src/model/config.ts";
import { askInitModel, type InitModelContext } from "#src/model/init-choice.ts";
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
  const context = (classification: "NC" | "P", answers: string[]) => {
    const prompter = scriptedPrompter(answers);
    const lines: string[] = [];
    const ctx: InitModelContext = {
      classification,
      endpoint: LOCAL,
      insecureLan: false,
      prompter,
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

    const { ctx, prompter, lines } = context("NC", ["anthropic", "claude-synthetic", "env"]);
    const chosen = await askInitModel({ allowHosted: true }, ctx);
    if (!chosen.ok || chosen.value === null) throw new Error("no hosted choice");
    expect(prompter.asked).toEqual(["Chat model", "Model name", "Where is the API key?"]);
    expect(chosen.value.config.chat).toMatchObject({
      provider: "anthropic",
      apiKey: { from: "env", variable: "ANTHROPIC_API_KEY" },
    });
    expect(lines.join("")).toContain("hosted model provider for chat");
  });

  test("a hosted pick without --allow-hosted is refused with exit 2", async () => {
    const { ctx } = context("NC", ["openai", "gpt-synthetic", "env"]);
    const refused = await askInitModel({}, ctx);
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "SECURITY_HOSTED_PROVIDER_REFUSED" },
    });
  });
});
