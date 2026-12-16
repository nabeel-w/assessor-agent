import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { type AaError, exitCodeFor, ModelProvider, type Result } from "@aa/core";
import {
  allowEndpoint,
  checkEmbeddingsProvider,
  checkHostedEndpoint,
  PROVIDER_REGISTRY,
  type ProviderProfile,
} from "@aa/llm";

/**
 * The provider setup guide (A1-T6) documents what the code does, so it is checked against the
 * code: the provider table against `PROVIDER_REGISTRY`, and the refusals it quotes against the
 * messages and exit codes the checks really give.
 */
const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const read = (path: string) => Bun.file(resolve(REPO_ROOT, path)).text();
const guide = await read("docs/providers.md");

/** The cells of the provider table row for `id`, or undefined when the guide has none. */
function rowOf(id: ModelProvider): string[] | undefined {
  const rows = guide.split("\n").filter((line) => line.startsWith(`| \`${id}\` |`));
  expect(rows).toHaveLength(1);
  return rows[0]
    ?.split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
}

const yesNo = (value: boolean) => (value ? "yes" : "no");
const EMBEDDINGS: Record<ProviderProfile["embeddings"], string> = {
  yes: "yes",
  no: "no",
  if_offered: "if the server offers it",
};

describe("docs/providers.md", () => {
  test("the README links to it", async () => {
    expect(await read("README.md")).toContain("(docs/providers.md)");
  });

  test("has one table row per provider id, matching the registry", () => {
    for (const id of ModelProvider.options) {
      const profile = PROVIDER_REGISTRY[id];
      const [, base, key, embeddings, jsonSchema, seed] = rowOf(id) ?? [];
      if (profile.base.kind !== "user") {
        const note = profile.base.kind === "pinned" ? "(fixed)" : "(default, changeable)";
        expect(base).toBe(`\`${profile.base.url}\` ${note}`);
      }
      if (profile.keyVariable === null) expect(key).toStartWith("none");
      else expect(key).toBe(`\`${profile.keyVariable}\``);
      expect(embeddings).toBe(EMBEDDINGS[profile.embeddings]);
      expect(jsonSchema).toBe(yesNo(profile.jsonSchema));
      expect(seed).toBe(yesNo(profile.seed));
    }
  });

  test("quotes each refusal with the message and exit code the checks give", () => {
    const openai = { provider: "openai", baseUrl: "https://example.com/v1" } as const;
    const policy = { classification: "NC", allowHosted: true, insecureLan: false } as const;
    const lan = { provider: "vllm", baseUrl: "http://192.168.1.20:8000/v1" } as const;
    const refusals: Result<unknown>[] = [
      checkHostedEndpoint({ classification: "OS", allowHosted: true }, "https://api.openai.com/v1"),
      checkHostedEndpoint({ classification: "NC", allowHosted: false }, "https://10.example/v1"),
      allowEndpoint(policy, openai, {}),
      allowEndpoint(policy, lan, {}),
      checkEmbeddingsProvider("anthropic"),
      checkEmbeddingsProvider("openrouter"),
    ];
    for (const refusal of refusals) {
      expect(refusal.ok).toBe(false);
      const error = (refusal as { error: AaError }).error;
      expect(guide).toContain(`| ${error.message} | ${exitCodeFor(error.code)} |`);
    }
  });

  test("states the NC-only rule and that subscription logins are not supported", () => {
    expect(guide).toContain("**NC engagements only.**");
    expect(guide).toMatch(
      /refuses a hosted endpoint for an engagement classified OS[\s\S]*exit code 2/,
    );
    expect(guide).toContain("## Subscription logins are not supported");
  });
});
