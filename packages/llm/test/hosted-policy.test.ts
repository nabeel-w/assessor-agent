import { describe, expect, test } from "bun:test";
import { Classification, EXIT_CODE, exitCodeFor, ProviderConfig } from "@aa/core";
import { checkHostedEndpoint, checkHostedPolicy } from "#src/hosted-policy.ts";

const LOCAL_URLS = [
  "http://127.0.0.1:8080/v1",
  "http://localhost:11434/v1",
  "http://[::1]:8080/v1",
  "http://192.168.1.20:8000/v1",
  "http://[fd00::5]/v1",
  "http://169.254.10.10/v1",
];
const HOSTED_HTTPS = "https://api.openai.com/v1";
const CLASSIFIED = Classification.options.filter((c) => c !== "NC");

const refusedWith = (code: string) => ({ ok: false, error: { code } });

describe("checkHostedEndpoint", () => {
  test.each(Classification.options)(
    "a local endpoint passes for %s, with or without --allow-hosted",
    (classification) => {
      for (const url of LOCAL_URLS) {
        for (const allowHosted of [false, true]) {
          expect(checkHostedEndpoint({ classification, allowHosted }, url)).toEqual({
            ok: true,
            value: undefined,
          });
        }
      }
    },
  );

  test("a hosted endpoint passes for NC with --allow-hosted over https", () => {
    const result = checkHostedEndpoint({ classification: "NC", allowHosted: true }, HOSTED_HTTPS);
    expect(result.ok).toBe(true);
  });

  test.each(CLASSIFIED)(
    "a hosted endpoint is refused for %s with exit code 2, even with --allow-hosted",
    (classification) => {
      for (const allowHosted of [false, true]) {
        const result = checkHostedEndpoint({ classification, allowHosted }, HOSTED_HTTPS);
        expect(result).toMatchObject(refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"));
        if (!result.ok) expect(exitCodeFor(result.error.code)).toBe(EXIT_CODE.security);
      }
    },
  );

  test("a hosted endpoint without --allow-hosted is refused with exit code 2", () => {
    const result = checkHostedEndpoint({ classification: "NC", allowHosted: false }, HOSTED_HTTPS);
    expect(result).toMatchObject(refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"));
    if (!result.ok) expect(result.error.message).toContain("--allow-hosted");
  });

  test("the local provider ids are not trusted: a public host under them is hosted", () => {
    const context = { classification: "OS", allowHosted: true } as const;
    for (const url of [
      "http://llm.example.com/v1",
      "http://localhost.evil.example/v1",
      "http://localhost./v1",
      "http://LocalHost.:11434/v1",
      "http://[::ffff:8.8.8.8]/v1",
    ]) {
      expect(checkHostedEndpoint(context, url)).toMatchObject(
        refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"),
      );
    }
  });

  test("a hosted endpoint over plain http is refused", () => {
    const result = checkHostedEndpoint(
      { classification: "NC", allowHosted: true },
      "http://api.openai.com/v1",
    );
    expect(result).toMatchObject(refusedWith("SECURITY_ENDPOINT_NOT_ALLOWED"));
    if (!result.ok) expect(exitCodeFor(result.error.code)).toBe(EXIT_CODE.security);
  });

  test.each([
    "not a url",
    "ftp://127.0.0.1/",
    "http://u:p@127.0.0.1/",
    "https://api.openai.com/v1?key=x",
  ])(
    "an endpoint ModelEndpointUrl would refuse (%p) is refused, even for NC with --allow-hosted",
    (url) => {
      expect(checkHostedEndpoint({ classification: "NC", allowHosted: true }, url)).toMatchObject(
        refusedWith("SECURITY_ENDPOINT_NOT_ALLOWED"),
      );
    },
  );

  test("fails closed on a forged classification or allowHosted value", () => {
    const forgedClass = { classification: "nc", allowHosted: true } as unknown as Parameters<
      typeof checkHostedEndpoint
    >[0];
    expect(checkHostedEndpoint(forgedClass, HOSTED_HTTPS).ok).toBe(false);
    const forgedAllow = { classification: "NC", allowHosted: "yes" } as unknown as Parameters<
      typeof checkHostedEndpoint
    >[0];
    expect(checkHostedEndpoint(forgedAllow, HOSTED_HTTPS).ok).toBe(false);
  });
});

describe("checkHostedPolicy", () => {
  const local = {
    provider: "ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "nomic-embed-text",
    apiKey: { from: "none" },
  };
  const hosted = {
    provider: "anthropic",
    baseUrl: "https://api.anthropic.com/v1/",
    model: "claude-sonnet-4",
    apiKey: { from: "keychain" },
  };
  const config = (allowHosted: boolean, chat = hosted, embeddings = local) =>
    ProviderConfig.parse({ chat, embeddings, allowHosted });

  test("all-local config passes for every classification", () => {
    for (const classification of Classification.options) {
      expect(checkHostedPolicy(classification, config(false, local, local)).ok).toBe(true);
    }
  });

  test("checks both roles", () => {
    expect(checkHostedPolicy("NC", config(true)).ok).toBe(true);
    expect(checkHostedPolicy("NC", config(false))).toMatchObject(
      refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"),
    );
    expect(checkHostedPolicy("NC", config(false, local, hosted))).toMatchObject(
      refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"),
    );
    for (const classification of CLASSIFIED) {
      expect(checkHostedPolicy(classification, config(true, local, hosted))).toMatchObject(
        refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"),
      );
    }
  });

  test("a hosted endpoint under a local provider id is still refused", () => {
    const disguised = { ...local, provider: "llama-cpp", baseUrl: "https://api.openai.com/v1" };
    expect(checkHostedPolicy("P", config(true, disguised, local))).toMatchObject(
      refusedWith("SECURITY_HOSTED_PROVIDER_REFUSED"),
    );
  });

  test.each([
    ["a role missing", (c: Record<string, unknown>) => ({ chat: c.chat, allowHosted: false })],
    ["a role that is not an endpoint", (c: Record<string, unknown>) => ({ ...c, chat: null })],
    ["no config at all", () => undefined],
    [
      "an allowHosted that is not a boolean",
      (c: Record<string, unknown>) => ({ ...c, allowHosted: "yes" }),
    ],
  ])("returns a refusal, never throws, for %s", (_, forge) => {
    const forged = forge(config(true, local, local)) as unknown as ProviderConfig;
    const result = checkHostedPolicy("NC", forged);
    expect(result).toMatchObject(refusedWith("SECURITY_ENDPOINT_NOT_ALLOWED"));
  });
});
