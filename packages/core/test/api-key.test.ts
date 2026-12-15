import { describe, expect, test } from "bun:test";
import { inspect } from "node:util";
import fc from "fast-check";
import { ApiKey } from "#src/api-key.ts";
import {
  deleteApiKey,
  providerKeyEntryName,
  resolveApiKey,
  storeApiKey,
} from "#src/api-key-lookup.ts";
import type { ModelProvider } from "#src/constants.ts";
import { memoryKeyStore } from "#src/ports/key-store.ts";
import { ApiKeySource } from "#src/schemas/model-provider.ts";

/** A synthetic key; it must never appear anywhere but `reveal()`. */
const PLANTED = "sk-test-PLANTED-a1t1-0000";

const keyOf = (value: string): ApiKey => {
  const result = ApiKey.from(value);
  if (!result.ok) throw new Error("test key refused");
  return result.value;
};

const envSource = ApiKeySource.parse({ from: "env", variable: "OPENAI_API_KEY" });
const keychainSource = ApiKeySource.parse({ from: "keychain" });

describe("ApiKey", () => {
  const key = keyOf(PLANTED);

  test("reveal() gives the key back", () => {
    expect(key.reveal()).toBe(PLANTED);
  });

  test("every way of printing or copying it hides the key", () => {
    const views = [
      JSON.stringify(key),
      JSON.stringify({ apiKey: key, nested: [{ key }] }),
      String(key),
      `${key}`,
      `prefix ${key}`,
      Bun.inspect(key),
      Bun.inspect({ key }),
      inspect(key, { showHidden: true, depth: 10 }),
      JSON.stringify(structuredClone(key)),
      JSON.stringify(Object.keys(key)),
      JSON.stringify(Object.getOwnPropertyNames(key)),
      JSON.stringify({ ...key }),
    ];
    for (const view of views) expect(view).not.toContain("PLANTED");
    expect(JSON.stringify(key)).toBe('"[redacted]"');
  });

  test("is frozen", () => {
    expect(Object.isFrozen(key)).toBe(true);
  });

  test.each([
    "",
    " sk-x",
    "sk-x ",
    "sk\nx",
    "sk\r\nInjected: 1",
    "sk\tx",
    "sk-é",
    "k".repeat(4097),
  ])("refuses the malformed key %p without echoing it", (value) => {
    const result = ApiKey.from(value);
    expect(result).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    if (!result.ok && value.length > 0) expect(result.error.message).not.toContain(value);
  });

  test("any visible-ASCII key round-trips and never shows in JSON", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[\x21-\x7e]{8,64}$/), (value) => {
        const wrapped = keyOf(value);
        expect(wrapped.reveal()).toBe(value);
        expect(JSON.stringify({ wrapped })).toBe('{"wrapped":"[redacted]"}');
      }),
    );
  });
});

describe("providerKeyEntryName", () => {
  test("names the provider's keychain entry", () => {
    expect(providerKeyEntryName("openai")).toEqual({ ok: true, value: "provider/openai" as never });
    expect(providerKeyEntryName("openai-compatible")).toMatchObject({ ok: true });
  });

  test("refuses a forged provider", () => {
    expect(providerKeyEntryName("../kek" as ModelProvider)).toMatchObject({
      ok: false,
      error: { code: "INTERNAL_UNEXPECTED" },
    });
  });
});

describe("resolveApiKey", () => {
  const noEnv = {};

  test("none gives null", async () => {
    const deps = { keyStore: memoryKeyStore(), env: noEnv };
    expect(await resolveApiKey({ from: "none" }, "llama-cpp", deps)).toEqual({
      ok: true,
      value: null,
    });
  });

  test("reads the key the keychain holds for the provider", async () => {
    const keyStore = memoryKeyStore();
    expect(await storeApiKey(keyStore, "openai", keyOf(PLANTED))).toEqual({
      ok: true,
      value: undefined,
    });
    const result = await resolveApiKey(keychainSource, "openai", { keyStore, env: noEnv });
    expect(result.ok && result.value?.reveal()).toBe(PLANTED);
    const other = await resolveApiKey(keychainSource, "gemini", { keyStore, env: noEnv });
    expect(other).toMatchObject({ ok: false, error: { code: "USER_NOT_FOUND" } });
  });

  test("deleteApiKey removes the stored key", async () => {
    const keyStore = memoryKeyStore();
    await storeApiKey(keyStore, "openrouter", keyOf(PLANTED));
    expect(await deleteApiKey(keyStore, "openrouter")).toEqual({ ok: true, value: true });
    expect(await deleteApiKey(keyStore, "openrouter")).toEqual({ ok: true, value: false });
  });

  test("a keychain value that is not a valid key is refused", async () => {
    const keyStore = memoryKeyStore();
    const name = providerKeyEntryName("openai");
    if (name.ok) await keyStore.set(name.value, "bad key\n");
    const result = await resolveApiKey(keychainSource, "openai", { keyStore, env: noEnv });
    expect(result).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
  });

  test("an unavailable keychain (headless Linux) hints at an environment variable", async () => {
    const keyStore = memoryKeyStore({ available: false });
    for (const result of [
      await resolveApiKey(keychainSource, "openai", { keyStore, env: noEnv }),
      await storeApiKey(keyStore, "openai", keyOf(PLANTED)),
      await deleteApiKey(keyStore, "openai"),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_KEYCHAIN_UNAVAILABLE" } });
      if (!result.ok) expect(result.error.message).toContain("environment variable");
    }
  });

  test("reads the named environment variable, and only an own property", async () => {
    const keyStore = memoryKeyStore();
    const env = { OPENAI_API_KEY: PLANTED };
    const result = await resolveApiKey(envSource, "openai", { keyStore, env });
    expect(result.ok && result.value?.reveal()).toBe(PLANTED);
    const inherited = Object.create({ OPENAI_API_KEY: PLANTED }) as Record<string, string>;
    for (const missing of [noEnv, { OPENAI_API_KEY: "" }, inherited]) {
      const absent = await resolveApiKey(envSource, "openai", { keyStore, env: missing });
      expect(absent).toMatchObject({ ok: false, error: { code: "USER_NOT_FOUND" } });
    }
  });

  test("a malformed environment value is refused without echoing it", async () => {
    const env = { OPENAI_API_KEY: `${PLANTED}\n` };
    const result = await resolveApiKey(envSource, "openai", { keyStore: memoryKeyStore(), env });
    expect(result).toMatchObject({ ok: false, error: { code: "USER_INVALID_ARGUMENT" } });
    expect(JSON.stringify(result)).not.toContain("PLANTED");
  });

  test("a forged source or provider is refused", async () => {
    const deps = { keyStore: memoryKeyStore(), env: { OPENAI_API_KEY: PLANTED } };
    const forged = { from: "inline", value: PLANTED } as unknown as ApiKeySource;
    expect(await resolveApiKey(forged, "openai", deps)).toMatchObject({
      ok: false,
      error: { code: "INTERNAL_UNEXPECTED" },
    });
    const badProvider = await resolveApiKey(keychainSource, "x/../y" as ModelProvider, deps);
    expect(badProvider).toMatchObject({ ok: false, error: { code: "INTERNAL_UNEXPECTED" } });
  });

  test("no error from any path carries the key", async () => {
    const keyStore = memoryKeyStore({ available: false });
    const env = { OPENAI_API_KEY: `${PLANTED} ` };
    const results = [
      await resolveApiKey(envSource, "openai", { keyStore, env }),
      await resolveApiKey(keychainSource, "openai", { keyStore, env }),
    ];
    for (const result of results) {
      expect(JSON.stringify(result)).not.toContain("PLANTED");
      expect(Bun.inspect(result)).not.toContain("PLANTED");
    }
  });
});
