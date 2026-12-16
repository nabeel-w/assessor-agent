import { describe, expect, test } from "bun:test";
import { type Classification, EXIT_CODE, exitCodeFor, type ModelProvider } from "@aa/core";
import fc from "fast-check";
import { allowEndpoint, type EndpointPolicy, isAllowedRequest } from "#src/allow-list.ts";
import { proxyApplies } from "#src/proxy-env.ts";

const POLICY: EndpointPolicy = { classification: "P", allowHosted: false, insecureLan: false };
const HOSTED_OK: EndpointPolicy = { classification: "NC", allowHosted: true, insecureLan: false };

const allow = (
  baseUrl: string,
  policy: EndpointPolicy = POLICY,
  env: Record<string, string> = {},
  provider: ModelProvider = "llama-cpp",
) => allowEndpoint(policy, { provider, baseUrl }, env);

const refusedCode = (result: ReturnType<typeof allow>) => {
  expect(result.ok).toBe(false);
  if (result.ok) return undefined;
  expect(exitCodeFor(result.error.code)).toBe(EXIT_CODE.security);
  return result.error.code;
};

describe("allowEndpoint", () => {
  test.each([
    ["http://127.0.0.1:8080/v1", "http://127.0.0.1:8080", "http://127.0.0.1:8080/v1/"],
    ["http://localhost:11434/v1", "http://127.0.0.1:11434", "http://127.0.0.1:11434/v1/"],
    ["http://[::1]:8080", "http://[::1]:8080", "http://[::1]:8080/"],
    ["https://192.168.1.20:8443/v1/", "https://192.168.1.20:8443", "https://192.168.1.20:8443/v1/"],
  ])("allows the local endpoint %s at its IP literal", (baseUrl, origin, base) => {
    expect(allow(baseUrl)).toEqual({ ok: true, value: { origin, base } });
  });

  test("plain http to a LAN or link-local server needs --insecure-lan", () => {
    for (const baseUrl of [
      "http://192.168.1.20:8000/v1",
      "http://[fd00::5]/v1",
      "http://169.254.1.1/v1",
    ]) {
      expect(refusedCode(allow(baseUrl))).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
      expect(allow(baseUrl, { ...POLICY, insecureLan: true }).ok).toBe(true);
    }
  });

  test("an API key never goes over plain http off the machine, even with --insecure-lan", () => {
    const lan = { ...POLICY, insecureLan: true };
    const withKey = (baseUrl: string) =>
      allowEndpoint(lan, { provider: "llama-cpp", baseUrl }, {}, true);
    expect(refusedCode(withKey("http://192.168.1.20:8000/v1"))).toBe(
      "SECURITY_ENDPOINT_NOT_ALLOWED",
    );
    expect(withKey("https://192.168.1.20:8443/v1").ok).toBe(true);
    expect(withKey("http://127.0.0.1:8080/v1").ok).toBe(true);
  });

  test("a hosted endpoint passes only the Amendment A1 gate", () => {
    const openai = "https://api.openai.com/v1";
    expect(refusedCode(allow(openai, POLICY, {}, "openai"))).toBe(
      "SECURITY_HOSTED_PROVIDER_REFUSED",
    );
    const classified: Classification[] = ["OS", "P", "S", "TS"];
    for (const classification of classified) {
      const policy = { ...HOSTED_OK, classification };
      expect(refusedCode(allow(openai, policy, {}, "openai"))).toBe(
        "SECURITY_HOSTED_PROVIDER_REFUSED",
      );
    }
    expect(allow(openai, HOSTED_OK, {}, "openai")).toEqual({
      ok: true,
      value: { origin: "https://api.openai.com", base: "https://api.openai.com/v1/" },
    });
    expect(
      refusedCode(allow("http://api.example.com/v1", HOSTED_OK, {}, "openai-compatible")),
    ).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
  });

  test("a name is hosted whatever the provider id says, so a local id cannot reach it", () => {
    for (const baseUrl of ["http://localhost.:8080/v1", "http://gpu.firm.internal/v1"]) {
      expect(refusedCode(allow(baseUrl))).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
    }
  });

  test("a fixed provider id is refused on any host but its registered one", () => {
    const result = allow("https://gateway.example.com/v1", HOSTED_OK, {}, "openai");
    expect(refusedCode(result)).toBe("SECURITY_ENDPOINT_NOT_ALLOWED");
  });

  test("a local endpoint is refused while a proxy variable applies to it", () => {
    const proxy = "http://proxy.example.com:3128";
    for (const name of ["HTTP_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]) {
      expect(refusedCode(allow("http://localhost:8080/v1", POLICY, { [name]: proxy }))).toBe(
        "SECURITY_ENDPOINT_NOT_ALLOWED",
      );
    }
    const exempt = { HTTP_PROXY: proxy, NO_PROXY: "example.com, 127.0.0.1" };
    expect(allow("http://localhost:8080/v1", POLICY, exempt).ok).toBe(true);
    expect(allow("https://api.openai.com/v1", HOSTED_OK, { HTTPS_PROXY: proxy }, "openai").ok).toBe(
      true,
    );
  });
});

describe("proxyApplies", () => {
  const proxy = { HTTP_PROXY: "http://proxy.example.com:3128" };
  test.each([
    [{}, false],
    [{ HTTP_PROXY: " " }, false],
    [proxy, true],
    [{ ...proxy, NO_PROXY: "*" }, false],
    [{ ...proxy, NO_PROXY: "localhost" }, true],
    [{ ...proxy, NO_PROXY: "127.0.0.10" }, true],
    [{ ...proxy, NO_PROXY: "127.0.0.1" }, false],
    [{ ...proxy, NO_PROXY: "127.0.0.1", no_proxy: "localhost" }, true],
  ])("%o -> %p", (env, applies) => {
    expect(proxyApplies("127.0.0.1", env)).toBe(applies);
  });

  test("an IPv6 literal is exempt bare or bracketed", () => {
    expect(proxyApplies("::1", { ...proxy, NO_PROXY: "[::1]" })).toBe(false);
    expect(proxyApplies("::1", { ...proxy, NO_PROXY: "::1" })).toBe(false);
  });
});

describe("isAllowedRequest", () => {
  const endpoint = { origin: "http://127.0.0.1:8080", base: "http://127.0.0.1:8080/v1/" };

  test("takes only URLs under the base path of the one origin", () => {
    expect(isAllowedRequest(endpoint, "http://127.0.0.1:8080/v1/chat/completions")).toBe(true);
    for (const url of [
      "http://127.0.0.1:8081/v1/chat/completions",
      "https://127.0.0.1:8080/v1/chat/completions",
      "http://localhost:8080/v1/chat/completions",
      "http://127.0.0.2:8080/v1/chat/completions",
      "http://127.0.0.1:8080/v2/chat/completions",
      "http://127.0.0.1:8080/v1/../admin",
      "http://user:pw@127.0.0.1:8080/v1/chat/completions",
      "not a url",
    ]) {
      expect(isAllowedRequest(endpoint, url)).toBe(false);
    }
  });

  test("refuses every other host and port (property)", () => {
    fc.assert(
      fc.property(fc.webUrl({ withQueryParameters: true, withFragments: true }), (url) => {
        const parsed = new URL(url);
        fc.pre(parsed.origin !== endpoint.origin);
        expect(isAllowedRequest(endpoint, url)).toBe(false);
      }),
    );
  });
});
