import { describe, expect, test } from "bun:test";
import {
  ApiKey,
  KeyStoreEntryName,
  ModelEndpoint,
  type ModelProvider,
  memoryKeyStore,
} from "@aa/core";
import fc from "fast-check";
import {
  apiKeyEntryName,
  apiKeyEntryOrigin,
  deleteApiKey,
  type KeyBinding,
  resolveApiKey,
  storeApiKey,
} from "#src/api-key-lookup.ts";
import { PROVIDER_HOSTS } from "#src/provider-hosts.ts";
import { PROVIDER_REGISTRY } from "#src/provider-registry.ts";

/** Synthetic keys; they must never appear anywhere but `reveal()`. */
const PLANTED = "sk-test-PLANTED-a1t1-0000";
const PLANTED_B = "sk-test-PLANTED-a1t1-BBBB";

const keyOf = (value: string): ApiKey => {
  const result = ApiKey.from(value);
  if (!result.ok) throw new Error("test key refused");
  return result.value;
};

const endpoint = (
  provider: ModelProvider,
  baseUrl: string,
  apiKey: unknown = { from: "keychain" },
): ModelEndpoint => ModelEndpoint.parse({ provider, baseUrl, model: "test-model", apiKey });

const OPENAI = endpoint("openai", "https://api.openai.com/v1");
const GROQ = endpoint("openai-compatible", "https://api.groq.com/openai/v1");
const MISTRAL = endpoint("openai-compatible", "https://api.mistral.ai/v1");
const noEnv = {};
const revealed = (result: Awaited<ReturnType<typeof resolveApiKey>>) =>
  result.ok ? result.value?.reveal() : undefined;

describe("apiKeyEntryName", () => {
  test("binds the entry to the provider id and the endpoint origin", () => {
    const name = apiKeyEntryName(OPENAI);
    expect(name.ok && name.value.startsWith("provider/openai/")).toBe(true);
    expect(name.ok && apiKeyEntryOrigin(name.value)).toBe("https://api.openai.com");
  });

  test.each([
    ["https://API.Groq.com/openai/v1", "https://api.groq.com"],
    ["https://bücher.example/v1", "https://xn--bcher-kva.example"],
    ["https://xn--bcher-kva.example:8443/v1", "https://xn--bcher-kva.example:8443"],
    ["https://gateway.example:443/v1", "https://gateway.example"],
    ["http://127.0.0.1:8080/v1", "http://127.0.0.1:8080"],
    ["http://[::1]:11434/v1", "http://[::1]:11434"],
    ["http://localhost:11434/v1", "http://localhost:11434"],
  ])("%p is keyed by the origin %p, reversibly", (baseUrl, origin) => {
    const name = apiKeyEntryName(endpoint("openai-compatible", baseUrl));
    if (!name.ok) throw new Error("entry name refused");
    expect(KeyStoreEntryName.safeParse(name.value).success).toBe(true);
    expect(apiKeyEntryOrigin(name.value)).toBe(origin);
  });

  test("the path does not change the entry; the host, port and scheme do", () => {
    const nameOf = (url: string) => apiKeyEntryName(endpoint("openai-compatible", url));
    expect(nameOf("https://gw.example/a/v1")).toEqual(nameOf("https://gw.example/b"));
    for (const other of [
      "https://gw2.example/v1",
      "https://gw.example:8443/",
      "http://gw.example/",
    ]) {
      expect(nameOf(other)).not.toEqual(nameOf("https://gw.example/v1"));
    }
  });

  test("any DNS name, IDN included, with any port fits the entry-name rule and decodes", () => {
    // A random label that starts `xn--` is punycode that rarely decodes (`xn--0`), and the URL
    // parser refuses it; real punycode labels come from `idn`.
    const label = fc
      .stringMatching(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/)
      .filter((text) => !text.startsWith("xn--"));
    const idn = fc.constantFrom("bücher", "münchen", "пример", "例え", "xn--bcher-kva");
    fc.assert(
      fc.property(
        fc.array(fc.oneof(label, idn), { minLength: 2, maxLength: 4 }),
        fc.integer({ min: 1, max: 65535 }),
        (labels, port) => {
          fc.pre(!/^\d+$/.test(labels.at(-1) ?? "") && !/^0x/.test(labels.at(-1) ?? ""));
          const url = new URL(`https://${labels.join(".")}:${port}/v1`);
          const name = apiKeyEntryName(endpoint("openai-compatible", url.href));
          expect(name.ok && apiKeyEntryOrigin(name.value)).toBe(url.origin);
        },
      ),
    );
  });

  test("a host too long for an entry name is refused, not truncated", () => {
    const long = `https://${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(60)}.example/v1`;
    expect(apiKeyEntryName(endpoint("openai-compatible", long))).toMatchObject({
      ok: false,
      error: { code: "USER_INVALID_ARGUMENT" },
    });
  });

  test("a provider id with a pinned base URL is refused for any other URL (#114)", () => {
    for (const [provider, host] of Object.entries(PROVIDER_HOSTS)) {
      const id = provider as ModelProvider;
      const { base } = PROVIDER_REGISTRY[id];
      if (base.kind !== "pinned") throw new Error(`${id} has no pinned base URL`);
      expect(apiKeyEntryName(endpoint(id, base.url)).ok).toBe(true);
      for (const url of [
        `https://${host}/other-path/v1`,
        "https://gateway.example/v1",
        `http://${host}/v1`,
        `https://${host}:8443/v1`,
        `https://${host}.evil.example/v1`,
      ]) {
        expect(apiKeyEntryName(endpoint(id, url))).toMatchObject({
          ok: false,
          error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" },
        });
      }
    }
  });

  test("refuses a forged provider or base URL", () => {
    const forged: KeyBinding[] = [
      { provider: "../kek" as ModelProvider, baseUrl: "https://api.openai.com/v1" },
      { provider: "openai-compatible", baseUrl: "https://u:p@gw.example/" as never },
      { provider: "openai-compatible", baseUrl: 42 as never },
      undefined as unknown as KeyBinding,
    ];
    for (const binding of forged) {
      expect(apiKeyEntryName(binding)).toMatchObject({
        ok: false,
        error: { code: "INTERNAL_UNEXPECTED" },
      });
    }
  });

  test.each([
    "engagement/abc/kek",
    "provider/openai",
    "provider/nope/mzxw6",
    "provider/openai/mzx",
    "provider/openai/mzxw6/x",
    "provider/openai/7777777777777777",
  ])("apiKeyEntryOrigin(%p) is null", (name) => {
    expect(apiKeyEntryOrigin(name)).toBeNull();
  });
});

describe("storeApiKey, deleteApiKey and the keychain path of resolveApiKey", () => {
  test("reads the key stored for the provider and endpoint", async () => {
    const keyStore = memoryKeyStore();
    expect(await storeApiKey(keyStore, OPENAI, keyOf(PLANTED))).toEqual({
      ok: true,
      value: undefined,
    });
    expect(revealed(await resolveApiKey(OPENAI, { keyStore, env: noEnv }))).toBe(PLANTED);
    const gemini = endpoint("gemini", "https://generativelanguage.googleapis.com/v1beta/openai/");
    expect(await resolveApiKey(gemini, { keyStore, env: noEnv })).toMatchObject({
      ok: false,
      error: { code: "USER_NOT_FOUND" },
    });
  });

  test("two openai-compatible services on different hosts keep separate keys", async () => {
    const keyStore = memoryKeyStore();
    await storeApiKey(keyStore, GROQ, keyOf(PLANTED));
    await storeApiKey(keyStore, MISTRAL, keyOf(PLANTED_B));
    expect(apiKeyEntryName(GROQ)).not.toEqual(apiKeyEntryName(MISTRAL));
    expect(revealed(await resolveApiKey(GROQ, { keyStore, env: noEnv }))).toBe(PLANTED);
    expect(revealed(await resolveApiKey(MISTRAL, { keyStore, env: noEnv }))).toBe(PLANTED_B);
  });

  test("a key stored for host A is never returned for any other host", async () => {
    const keyStore = memoryKeyStore();
    await storeApiKey(keyStore, GROQ, keyOf(PLANTED));
    const label = fc.stringMatching(/^[a-z][a-z0-9-]{0,20}[a-z0-9]$/);
    await fc.assert(
      fc.asyncProperty(label, fc.constantFrom("", ":8443", ":443"), async (host, port) => {
        const other = endpoint("openai-compatible", `https://${host}.example${port}/openai/v1`);
        const result = await resolveApiKey(other, { keyStore, env: noEnv });
        expect(result).toMatchObject({ ok: false, error: { code: "USER_NOT_FOUND" } });
      }),
    );
    for (const url of ["http://api.groq.com/openai/v1", "https://api.groq.com:8443/openai/v1"]) {
      const result = await resolveApiKey(endpoint("openai-compatible", url), {
        keyStore,
        env: noEnv,
      });
      expect(result).toMatchObject({ ok: false, error: { code: "USER_NOT_FOUND" } });
    }
  });

  test("a fixed provider id pointed at another host never reads the keychain", async () => {
    const keyStore = memoryKeyStore();
    await storeApiKey(keyStore, OPENAI, keyOf(PLANTED));
    const redirected = endpoint("openai", "https://gateway.example/v1");
    const result = await resolveApiKey(redirected, { keyStore, env: noEnv });
    expect(result).toMatchObject({ ok: false, error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } });
    expect(JSON.stringify(result)).not.toContain("PLANTED");
  });

  test("deleteApiKey removes the stored key", async () => {
    const keyStore = memoryKeyStore();
    await storeApiKey(keyStore, GROQ, keyOf(PLANTED));
    expect(await deleteApiKey(keyStore, MISTRAL)).toEqual({ ok: true, value: false });
    expect(await deleteApiKey(keyStore, GROQ)).toEqual({ ok: true, value: true });
    expect(await deleteApiKey(keyStore, GROQ)).toEqual({ ok: true, value: false });
  });

  test("a keychain value that is not a valid key is refused", async () => {
    const keyStore = memoryKeyStore();
    const name = apiKeyEntryName(OPENAI);
    if (name.ok) await keyStore.set(name.value, "bad key\n");
    expect(await resolveApiKey(OPENAI, { keyStore, env: noEnv })).toMatchObject({
      ok: false,
      error: { code: "USER_INVALID_ARGUMENT" },
    });
  });

  test("an unavailable keychain (headless Linux) hints at an environment variable", async () => {
    const keyStore = memoryKeyStore({ available: false });
    for (const result of [
      await resolveApiKey(OPENAI, { keyStore, env: noEnv }),
      await storeApiKey(keyStore, OPENAI, keyOf(PLANTED)),
      await deleteApiKey(keyStore, OPENAI),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_KEYCHAIN_UNAVAILABLE" } });
      if (!result.ok) expect(result.error.message).toContain("environment variable");
    }
  });
});

describe("resolveApiKey", () => {
  const envOpenAi = endpoint("openai", "https://api.openai.com/v1", {
    from: "env",
    variable: "OPENAI_API_KEY",
  });

  test("none gives null", async () => {
    const local = endpoint("llama-cpp", "http://127.0.0.1:8080/v1", { from: "none" });
    expect(await resolveApiKey(local, { keyStore: memoryKeyStore(), env: noEnv })).toEqual({
      ok: true,
      value: null,
    });
  });

  test("reads the named environment variable, and only an own property", async () => {
    const keyStore = memoryKeyStore();
    const env = { OPENAI_API_KEY: PLANTED };
    expect(revealed(await resolveApiKey(envOpenAi, { keyStore, env }))).toBe(PLANTED);
    const inherited = Object.create({ OPENAI_API_KEY: PLANTED }) as Record<string, string>;
    for (const missing of [noEnv, { OPENAI_API_KEY: "" }, inherited]) {
      const absent = await resolveApiKey(envOpenAi, { keyStore, env: missing });
      expect(absent).toMatchObject({ ok: false, error: { code: "USER_NOT_FOUND" } });
    }
  });

  test("a fixed provider id pointed at another host is refused for an env key too", async () => {
    const redirected = { ...envOpenAi, baseUrl: "https://gateway.example/v1" } as ModelEndpoint;
    const env = { OPENAI_API_KEY: PLANTED };
    const result = await resolveApiKey(redirected, { keyStore: memoryKeyStore(), env });
    expect(result).toMatchObject({ ok: false, error: { code: "SECURITY_ENDPOINT_NOT_ALLOWED" } });
  });

  test("a malformed environment value is refused without echoing it", async () => {
    const env = { OPENAI_API_KEY: `${PLANTED}\n` };
    const result = await resolveApiKey(envOpenAi, { keyStore: memoryKeyStore(), env });
    expect(result).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    expect(JSON.stringify(result)).not.toContain("PLANTED");
  });

  test("a forged source, provider or endpoint is refused", async () => {
    const deps = { keyStore: memoryKeyStore(), env: { OPENAI_API_KEY: PLANTED, AA_X: PLANTED } };
    const forged = [
      { ...OPENAI, apiKey: { from: "inline", value: PLANTED } },
      { ...OPENAI, apiKey: { from: "env", variable: "AA_X" } },
      { ...OPENAI, provider: "x/../y" },
      { ...OPENAI, baseUrl: "https://api.openai.com/v1?key=x" },
      undefined,
    ] as unknown as ModelEndpoint[];
    for (const value of forged) {
      expect(await resolveApiKey(value, deps)).toMatchObject({
        ok: false,
        error: { code: "INTERNAL_UNEXPECTED" },
      });
    }
  });

  test("no error from any path carries the key", async () => {
    const keyStore = memoryKeyStore({ available: false });
    const env = { OPENAI_API_KEY: `${PLANTED} ` };
    for (const result of [
      await resolveApiKey(envOpenAi, { keyStore, env }),
      await resolveApiKey(OPENAI, { keyStore, env }),
    ]) {
      expect(JSON.stringify(result)).not.toContain("PLANTED");
      expect(Bun.inspect(result)).not.toContain("PLANTED");
    }
  });
});
