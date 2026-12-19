import { describe, expect, test } from "bun:test";
import type { AuditLog } from "@aa/audit";
import { ApiKey, ModelEndpoint, memoryKeyStore, type ProviderConfig } from "@aa/core";
import type { ModelChoice } from "#src/model/choice.ts";
import { recordConfig } from "#src/model/record.ts";

const PLANTED = "sk-test-PLANTED-p9-0000";

function prepared() {
  const key = ApiKey.from(PLANTED);
  if (!key.ok) throw new Error("test key refused");
  const endpoint = ModelEndpoint.parse({
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    model: "test-model",
    apiKey: { from: "keychain" },
  });
  const choice = { endpoint, typedKey: key.value } as unknown as ModelChoice;
  return { config: {} as ProviderConfig, choice };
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
