import { describe, expect, test } from "bun:test";
import {
  aaError,
  EngagementId,
  err,
  type KeyStorePort,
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
});
