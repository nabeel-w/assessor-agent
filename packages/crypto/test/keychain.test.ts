import { describe, expect, mock, test } from "bun:test";
import { EngagementId, KeyStoreEntryName, type Result } from "@aa/core";
import { bunKeyStore, KEYCHAIN_SERVICE, kekEntryName, type SecretsApi } from "#src/keychain.ts";
import { expectErr, unwrap } from "./support/bytes.ts";

const NAME = KeyStoreEntryName.parse("provider/openai");

/** A fake of `Bun.secrets`: the tests never reach the OS keychain. */
function fakeSecrets(fail?: () => never) {
  const entries = new Map<string, string>();
  const key = (o: { service: string; name: string }) => `${o.service}\u0000${o.name}`;
  const calls: unknown[] = [];
  const secrets: SecretsApi = {
    get: mock(async (o) => {
      calls.push(o);
      fail?.();
      return entries.get(key(o)) ?? null;
    }),
    set: mock(async (o) => {
      calls.push(o);
      fail?.();
      entries.set(key(o), o.value);
    }),
    delete: mock(async (o) => {
      calls.push(o);
      fail?.();
      return entries.delete(key(o));
    }),
  };
  return { secrets, calls };
}

describe("bunKeyStore", () => {
  test("round-trips a named secret under the app's service, kept local on Windows", async () => {
    const { secrets, calls } = fakeSecrets();
    const store = bunKeyStore(undefined, secrets);
    unwrap(await store.set(NAME, "sk-synthetic-value"));
    expect(unwrap(await store.get(NAME))).toBe("sk-synthetic-value");
    expect(unwrap(await store.delete(NAME))).toBe(true);
    expect(unwrap(await store.get(NAME))).toBeNull();
    expect(unwrap(await store.delete(NAME))).toBe(false);
    expect(calls[0]).toEqual({
      service: KEYCHAIN_SERVICE,
      name: NAME,
      value: "sk-synthetic-value",
      persist: "local",
    });
  });

  test("maps a platform error to INTERNAL_KEYCHAIN_UNAVAILABLE and keeps it as a hidden cause", async () => {
    const platform = Object.assign(new Error("libsecret not available"), {
      code: "ERR_SECRETS_PLATFORM_ERROR",
    });
    const { secrets } = fakeSecrets(() => {
      throw platform;
    });
    const store = bunKeyStore("com.assessor-agent.test", secrets);
    const results: Result<unknown>[] = [
      await store.get(NAME),
      await store.set(NAME, "v"),
      await store.delete(NAME),
    ];
    for (const result of results) {
      expectErr(result, "INTERNAL_KEYCHAIN_UNAVAILABLE");
      if (!result.ok) {
        expect(result.error.cause).toBe(platform);
        expect(JSON.stringify(result.error)).not.toContain("libsecret");
      }
    }
  });

  test("maps a synchronous throw too", async () => {
    const secrets: SecretsApi = {
      get: () => {
        throw new Error("sync");
      },
      set: async () => {},
      delete: async () => false,
    };
    expectErr(await bunKeyStore(undefined, secrets).get(NAME), "INTERNAL_KEYCHAIN_UNAVAILABLE");
  });

  test("checks names and values before calling the keychain", async () => {
    const { secrets, calls } = fakeSecrets();
    const store = bunKeyStore(undefined, secrets);
    expectErr(await store.get("Has Spaces" as KeyStoreEntryName), "INTERNAL_UNEXPECTED");
    expectErr(await store.set(NAME, ""), "USER_INVALID_ARGUMENT");
    expect(calls).toHaveLength(0);
  });
});

test("kekEntryName names the engagement's KEK", () => {
  const id = EngagementId.generate();
  expect(String(kekEntryName(id))).toBe(`engagement/${id}/kek`);
});
