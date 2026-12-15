import { describe, expect, mock, test } from "bun:test";
import { aaError, type EngagementKeyWraps, err, memoryKeyStore, ok, type Result } from "@aa/core";
import { KEY_BYTES } from "#src/key-material.ts";
import { kekEntryName } from "#src/keychain.ts";
import { randomBytes } from "#src/random.ts";
import { unlockWithFallback } from "#src/unlock-keys.ts";
import { expectErr, unwrap } from "./support/bytes.ts";
import { newEngagement, PASSPHRASE, sameDataKey } from "./support/engagement.ts";

const answering = (text: string) => mock(async (): Promise<Result<string>> => ok(text));

describe("keychain missing: create falls back cleanly", () => {
  test("headless create skips the KEK wrap, says why, and the passphrase unlocks", async () => {
    const { created, engagementId, deps } = await newEngagement({
      keyStore: memoryKeyStore({ available: false }),
    });
    expect(created.wraps.keychain).toBeUndefined();
    expect(created.wraps.recovery).toBeDefined();
    expect(created.keychainError?.code).toBe("INTERNAL_KEYCHAIN_UNAVAILABLE");
    const ask = answering(PASSPHRASE);
    const outcome = unwrap(await unlockWithFallback(engagementId, created.wraps, ask, deps));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(outcome.via).toBe("passphrase");
    if (outcome.via === "passphrase") expect(outcome.keychainError.code).toBe("USER_NOT_FOUND");
    expect(await sameDataKey(created.session, outcome.session)).toBe(true);
  });
});

describe("unlockWithFallback", () => {
  test("uses the keychain and never asks for the passphrase when it works", async () => {
    const { created, engagementId, deps, counter } = await newEngagement();
    const ask = answering(PASSPHRASE);
    const outcome = unwrap(await unlockWithFallback(engagementId, created.wraps, ask, deps));
    expect(outcome.via).toBe("keychain");
    expect(ask).not.toHaveBeenCalled();
    expect(counter.calls()).toBe(1);
    expect(await sameDataKey(created.session, outcome.session)).toBe(true);
  });

  test.each([
    ["the keychain became unreachable", "INTERNAL_KEYCHAIN_UNAVAILABLE"],
    ["the KEK was deleted from the keychain", "USER_NOT_FOUND"],
    ["the keychain holds another KEK", "SECURITY_DECRYPT_FAILED"],
  ] as const)("falls back to the passphrase when %s", async (situation, code) => {
    const { created, engagementId, deps, keyStore } = await newEngagement();
    let store = keyStore;
    if (situation === "the keychain became unreachable")
      store = memoryKeyStore({ available: false });
    if (situation === "the KEK was deleted from the keychain") {
      expect(unwrap(await keyStore.delete(kekEntryName(engagementId)))).toBe(true);
    }
    if (situation === "the keychain holds another KEK") {
      unwrap(await keyStore.set(kekEntryName(engagementId), randomBytes(KEY_BYTES).toBase64()));
    }
    const ask = answering(PASSPHRASE);
    const outcome = unwrap(
      await unlockWithFallback(engagementId, created.wraps, ask, { ...deps, keyStore: store }),
    );
    expect(ask).toHaveBeenCalledTimes(1);
    expect(outcome.via).toBe("passphrase");
    if (outcome.via === "passphrase") expect(outcome.keychainError.code).toBe(code);
    expect(await sameDataKey(created.session, outcome.session)).toBe(true);
  });

  test("a wrong passphrase after the fallback fails with the opaque error", async () => {
    const { created, engagementId, deps } = await newEngagement({
      keyStore: memoryKeyStore({ available: false }),
    });
    expectErr(
      await unlockWithFallback(engagementId, created.wraps, answering("wrong passphrase"), deps),
      "SECURITY_DECRYPT_FAILED",
    );
  });

  test("passes on a failure to read the passphrase", async () => {
    const { created, engagementId, deps } = await newEngagement({
      keyStore: memoryKeyStore({ available: false }),
    });
    const cancelled = err(aaError("USER_INVALID_ARGUMENT", "Cancelled"));
    expectErr(
      await unlockWithFallback(engagementId, created.wraps, async () => cancelled, deps),
      "USER_INVALID_ARGUMENT",
    );
  });

  test("does not ask for a passphrase when the wraps themselves are malformed", async () => {
    const { created, engagementId, deps } = await newEngagement();
    const wraps = { ...created.wraps, formatVersion: 2 } as unknown as EngagementKeyWraps;
    const ask = answering(PASSPHRASE);
    expectErr(await unlockWithFallback(engagementId, wraps, ask, deps), "SECURITY_REFUSED");
    expect(ask).not.toHaveBeenCalled();
  });
});
