import { describe, expect, test } from "bun:test";
import type { AuditLog } from "@aa/audit";
import {
  ApiKey,
  aaError,
  err,
  ModelEndpoint,
  memoryKeyStore,
  ok,
  type ProviderConfig,
} from "@aa/core";
import { apiKeyEntryName, readStoredApiKey, storeApiKey } from "@aa/llm";
import type { ModelChoice } from "#src/model/choice.ts";
import { type PreparedConfig, recordConfig, warnHosted } from "#src/model/record.ts";

const PLANTED = "sk-test-PLANTED-p9-0000";

const FAILING_LOG = {
  append: async () => err(aaError("INTERNAL_IO", "synthetic append failure")),
} as unknown as AuditLog;
const WORKING_LOG = { append: async () => ok(undefined) } as unknown as AuditLog;

function prepared(): PreparedConfig {
  const key = ApiKey.from(PLANTED);
  if (!key.ok) throw new Error("test key refused");
  const endpoint = ModelEndpoint.parse({
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    model: "test-model",
    apiKey: { from: "keychain" },
  });
  const choice = { endpoint, typedKey: key.value } as unknown as ModelChoice;
  return { config: {} as ProviderConfig, choice, hosted: [] };
}

describe("recordConfig", () => {
  test("with no keychain (headless Linux), a typed key is refused with a --key-env hint", async () => {
    let appended = false;
    const log = {
      append: async () => {
        appended = true;
        throw new Error("must not be reached");
      },
    } as unknown as AuditLog;
    const result = await recordConfig(prepared(), log, memoryKeyStore({ available: false }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("INTERNAL_KEYCHAIN_UNAVAILABLE");
    expect(result.error.message).toContain("--key-env");
    expect(result.error.message).not.toContain(PLANTED);
    expect(appended).toBe(false);
  });
});

describe("recordConfig puts the keychain back when the entry is not written (#122)", () => {
  const stored = async (keyStore: ReturnType<typeof memoryKeyStore>) => {
    const read = await readStoredApiKey(keyStore, prepared().choice.endpoint);
    if (!read.ok) throw new Error(read.error.message);
    return read.value?.reveal() ?? null;
  };

  test("a key that was not there before is removed again", async () => {
    const keyStore = memoryKeyStore();
    const result = await recordConfig(prepared(), FAILING_LOG, keyStore);
    expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_IO" } });
    expect(await stored(keyStore)).toBeNull();
    const entry = apiKeyEntryName(prepared().choice.endpoint);
    if (!entry.ok) throw new Error("no entry name");
    expect(await keyStore.get(entry.value)).toEqual({ ok: true, value: null });
  });

  test("a key it replaced is stored again", async () => {
    const keyStore = memoryKeyStore();
    const older = ApiKey.from("sk-test-OLDER-p11-0000");
    if (!older.ok) throw new Error("test key refused");
    await storeApiKey(keyStore, prepared().choice.endpoint, older.value);
    expect((await recordConfig(prepared(), FAILING_LOG, keyStore)).ok).toBe(false);
    expect(await stored(keyStore)).toBe("sk-test-OLDER-p11-0000");
  });

  test("on success the key stays, and the returned undo removes it (aa init's clean-up)", async () => {
    const keyStore = memoryKeyStore();
    const result = await recordConfig(prepared(), WORKING_LOG, keyStore);
    if (!result.ok) throw new Error(result.error.message);
    expect(await stored(keyStore)).toBe(PLANTED);
    await result.value();
    expect(await stored(keyStore)).toBeNull();
  });
});

describe("warnHosted (#122)", () => {
  test("warns only for a configuration with hosted roles, naming them", () => {
    const lines: string[] = [];
    warnHosted(prepared(), (line) => lines.push(line));
    expect(lines).toEqual([]);
    warnHosted({ ...prepared(), hosted: ["chat", "embeddings"] }, (line) => lines.push(line));
    expect(lines.join("")).toContain("hosted model provider for chat and embeddings");
  });
});
