import { describe, expect, test } from "bun:test";
import * as core from "#src/index.ts";
import {
  checkKeyStoreEntry,
  KeyStoreEntryName,
  keychainUnavailable,
  memoryKeyStore,
} from "#src/ports/key-store.ts";

const name = KeyStoreEntryName.parse("engagement/0193c0de-0000-7000-8000-000000000000/kek");

describe("KeyStoreEntryName", () => {
  test.each(["provider/openai", "engagement/abc-1/kek", "a", "x.y_z-1/2", "x".repeat(512)])(
    "accepts %p",
    (n) => {
      expect(KeyStoreEntryName.safeParse(n).success).toBe(true);
    },
  );

  test.each([
    "",
    "Provider",
    "has space",
    "/leading",
    "trailing/",
    "a//b",
    "a\nb",
    "x".repeat(513),
  ])("refuses %p", (n) => {
    expect(KeyStoreEntryName.safeParse(n).success).toBe(false);
  });
});

describe("checkKeyStoreEntry", () => {
  test("refuses a forged name and an empty value", () => {
    expect(checkKeyStoreEntry("Not Valid").ok).toBe(false);
    expect(checkKeyStoreEntry(name, "")).toMatchObject({
      error: { code: "USER_INVALID_ARGUMENT" },
    });
    expect(checkKeyStoreEntry(name, "v").ok).toBe(true);
  });
});

describe("memoryKeyStore", () => {
  test("stores, replaces, reads and deletes named secrets", async () => {
    const store = memoryKeyStore();
    expect(await store.get(name)).toEqual({ ok: true, value: null });
    await store.set(name, "one");
    await store.set(name, "two");
    expect(await store.get(name)).toEqual({ ok: true, value: "two" });
    expect(await store.delete(name)).toEqual({ ok: true, value: true });
    expect(await store.delete(name)).toEqual({ ok: true, value: false });
  });

  test("two stores share nothing", async () => {
    const a = memoryKeyStore();
    await a.set(name, "secret");
    expect(await memoryKeyStore().get(name)).toEqual({ ok: true, value: null });
  });

  test("unavailable, it fails every call like headless Linux", async () => {
    const store = memoryKeyStore({ available: false });
    for (const result of [
      await store.get(name),
      await store.set(name, "v"),
      await store.delete(name),
    ]) {
      expect(result).toMatchObject({ ok: false, error: { code: "INTERNAL_KEYCHAIN_UNAVAILABLE" } });
    }
  });

  test("keychainUnavailable keeps the cause out of JSON", () => {
    const error = keychainUnavailable(new Error("libsecret not available"));
    expect(error.cause).toBeInstanceOf(Error);
    expect(JSON.stringify(error)).not.toContain("libsecret");
  });
});

test("index exports the key store port and the wrapped-key schema", () => {
  for (const n of [
    "KeyStoreEntryName",
    "memoryKeyStore",
    "checkKeyStoreEntry",
    "keychainUnavailable",
    "EngagementKeyWraps",
    "KEY_WRAPS_FORMAT_VERSION",
  ]) {
    expect(core).toHaveProperty(n);
  }
});
