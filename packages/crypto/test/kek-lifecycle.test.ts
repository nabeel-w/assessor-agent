import { describe, expect, test } from "bun:test";
import {
  aaError,
  EngagementId,
  err,
  type KeyStorePort,
  keychainUnavailable,
  memoryKeyStore,
  type Result,
} from "@aa/core";
import { createEngagementKeysWith } from "#src/engagement-keys.ts";
import { kekEntryName } from "#src/keychain.ts";
import { expectErr, unwrap } from "./support/bytes.ts";
import { countingKdf, newEngagement, PASSPHRASE } from "./support/engagement.ts";

/** A keychain whose `set` stores the value and then fails with `fail`. */
function storeThenFail(fail: () => Promise<Result<void>>) {
  const inner = memoryKeyStore();
  const store: KeyStorePort = {
    get: inner.get,
    delete: inner.delete,
    set: async (name, value) => {
      unwrap(await inner.set(name, value));
      return fail();
    },
  };
  return { store, inner };
}

const create = (engagementId: EngagementId, keyStore: KeyStorePort) => {
  const counter = countingKdf();
  const request = { engagementId, passphrase: PASSPHRASE };
  return { counter, result: createEngagementKeysWith(request, { keyStore }, counter.kdf) };
};

describe("the engagement KEK in the keychain", () => {
  test("create refuses an id whose KEK is already there and leaves that KEK alone", async () => {
    const { engagementId, keyStore } = await newEngagement();
    const before = unwrap(await keyStore.get(kekEntryName(engagementId)));
    const again = create(engagementId, keyStore);
    expectErr(await again.result, "USER_CONFLICT");
    expect(again.counter.calls()).toBe(0);
    expect(unwrap(await keyStore.get(kekEntryName(engagementId)))).toBe(before);
  });

  test("a keychain failure after the KEK was stored deletes it and fails create", async () => {
    const failure = aaError("INTERNAL_UNEXPECTED", "keychain write not confirmed");
    const { store, inner } = storeThenFail(async () => err(failure));
    const engagementId = EngagementId.generate();
    expectErr(await create(engagementId, store).result, "INTERNAL_UNEXPECTED");
    expect(unwrap(await inner.get(kekEntryName(engagementId)))).toBeNull();
  });

  test("a programmer error after the KEK was stored deletes it and is thrown on", async () => {
    const bug = new TypeError("bad argument");
    const { store, inner } = storeThenFail(async () => {
      throw bug;
    });
    const engagementId = EngagementId.generate();
    await expect(create(engagementId, store).result).rejects.toBe(bug);
    expect(unwrap(await inner.get(kekEntryName(engagementId)))).toBeNull();
  });

  test("a keychain that cannot be read is not written: the wrap is skipped, never a blind replace", async () => {
    const inner = memoryKeyStore();
    let sets = 0;
    const store: KeyStorePort = {
      get: async () => err(keychainUnavailable()),
      delete: inner.delete,
      set: async (name, value) => {
        sets++;
        return inner.set(name, value);
      },
    };
    const created = unwrap(await create(EngagementId.generate(), store).result);
    expect(created.wraps.keychain).toBeUndefined();
    expect(created.keychainError?.code).toBe("INTERNAL_KEYCHAIN_UNAVAILABLE");
    expect(sets).toBe(0);
  });

  test("a delete that fails or throws after a failed wrap is reported with the original error", async () => {
    const failure = aaError("INTERNAL_UNEXPECTED", "keychain write not confirmed");
    for (const remove of [
      async () => err(aaError("INTERNAL_IO", "delete refused")),
      async () => {
        throw new Error("delete threw");
      },
    ]) {
      const { store } = storeThenFail(async () => err(failure));
      const broken: KeyStorePort = { ...store, delete: remove };
      const result = await create(EngagementId.generate(), broken).result;
      expectErr(result, "INTERNAL_UNEXPECTED");
      if (!result.ok) expect(result.error.message).toContain("also failed");
    }
  });

  test("the request is read once: a passphrase getter cannot pass the length check and change", async () => {
    let reads = 0;
    const request = {
      engagementId: EngagementId.generate(),
      get passphrase() {
        reads++;
        return reads === 1 ? PASSPHRASE : "short";
      },
    };
    const counter = countingKdf();
    unwrap(await createEngagementKeysWith(request, { keyStore: memoryKeyStore() }, counter.kdf));
    expect(reads).toBe(1);
  });
});
