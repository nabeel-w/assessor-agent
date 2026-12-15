import { describe, expect, test } from "bun:test";
import { type EngagementId, type EngagementKeyWraps, memoryKeyStore } from "@aa/core";
import { KEY_BYTES } from "#src/key-material.ts";
import { kekEntryName } from "#src/keychain.ts";
import { randomBytes } from "#src/random.ts";
import { formatRecoveryCode } from "#src/recovery-code.ts";
import { type UnlockSecret, unlockEngagementKeys } from "#src/unlock-keys.ts";
import { expectErr, flipBit, unwrap } from "./support/bytes.ts";
import { newEngagement, PASSPHRASE } from "./support/engagement.ts";

const passphrase = (text: string): UnlockSecret => ({ kind: "passphrase", passphrase: text });
const KEYCHAIN: UnlockSecret = { kind: "keychain" };

describe("a wrong passphrase", () => {
  test("costs exactly one Argon2id run, the same as the right one", async () => {
    const { created, engagementId, deps, counter } = await newEngagement();
    const before = counter.calls();
    const wrong = await unlockEngagementKeys(engagementId, created.wraps, passphrase("x"), deps);
    expect(counter.calls() - before).toBe(1);
    const right = await unlockEngagementKeys(
      engagementId,
      created.wraps,
      passphrase(PASSPHRASE),
      deps,
    );
    expect(counter.calls() - before).toBe(2);
    expectErr(wrong, "SECURITY_DECRYPT_FAILED");
    expect(right.ok).toBe(true);
  });

  test.each(["", "correct horse battery stapl", "correct horse battery staple "])(
    "fails with the opaque error after one Argon2id run: %p",
    async (text) => {
      const { created, engagementId, deps, counter } = await newEngagement();
      const before = counter.calls();
      expectErr(
        await unlockEngagementKeys(engagementId, created.wraps, passphrase(text), deps),
        "SECURITY_DECRYPT_FAILED",
      );
      expect(counter.calls() - before).toBe(1);
    },
  );
});

describe("every wrong secret and changed wrap gives one and the same error", () => {
  test("wrong passphrase, recovery key, KEK, flipped bit and moved wrap are indistinguishable", async () => {
    const { created, engagementId, deps, keyStore } = await newEngagement();
    const { wraps } = created;
    const unlock = (secret: UnlockSecret, w: EngagementKeyWraps = wraps, id = engagementId) =>
      unlockEngagementKeys(id, w, secret, deps);
    const flipped = flipBit(Uint8Array.fromBase64(wraps.passphrase.sealed), 100).toBase64();
    const otherCode = formatRecoveryCode(randomBytes(KEY_BYTES));
    const failures = [
      await unlock(passphrase("not the passphrase")),
      await unlock({ kind: "recovery", code: otherCode }),
      await unlock(passphrase(PASSPHRASE), {
        ...wraps,
        passphrase: { ...wraps.passphrase, sealed: flipped },
      }),
      // The recovery wrap moved into the keychain slot.
      await unlock(KEYCHAIN, { ...wraps, keychain: wraps.recovery ?? "" }),
    ];
    unwrap(await keyStore.set(kekEntryName(engagementId), randomBytes(KEY_BYTES).toBase64()));
    failures.push(await unlock(KEYCHAIN));
    const errors = failures.map((result) => (result.ok ? undefined : result.error));
    expect(errors[0]?.code).toBe("SECURITY_DECRYPT_FAILED");
    for (const error of errors) expect(error).toBe(errors[0]);
  });

  test("wraps copied to another engagement do not open there", async () => {
    const a = await newEngagement();
    const b = await newEngagement({ keyStore: a.keyStore });
    expectErr(
      await unlockEngagementKeys(b.engagementId, a.created.wraps, passphrase(PASSPHRASE), a.deps),
      "SECURITY_DECRYPT_FAILED",
    );
  });
});

describe("a tampered engagement.toml", () => {
  test.each([
    { memoryKiB: 64, passes: 1, parallelism: 1 },
    { memoryKiB: 1_048_576, passes: 3, parallelism: 1 },
  ])(
    "Argon2id parameters outside the spec's bounds are refused before any Argon2id run: %o",
    async (argon2id) => {
      const { created, engagementId, deps, counter } = await newEngagement();
      const before = counter.calls();
      const wraps = { ...created.wraps, passphrase: { ...created.wraps.passphrase, argon2id } };
      expectErr(
        await unlockEngagementKeys(engagementId, wraps, passphrase(PASSPHRASE), deps),
        "SECURITY_REFUSED",
      );
      expect(counter.calls()).toBe(before);
    },
  );

  test("an extra field or a non-base64 wrap is refused", async () => {
    const { created, engagementId, deps } = await newEngagement();
    const extra = { ...created.wraps, plaintextKey: "AAAA" } as EngagementKeyWraps;
    const notBase64 = { ...created.wraps, keychain: "not base64!" };
    for (const wraps of [extra, notBase64]) {
      expectErr(
        await unlockEngagementKeys(engagementId, wraps, KEYCHAIN, deps),
        "SECURITY_REFUSED",
      );
    }
  });

  test("an invalid engagement id is refused", async () => {
    const { created, deps } = await newEngagement();
    expectErr(
      await unlockEngagementKeys("x" as EngagementId, created.wraps, KEYCHAIN, deps),
      "USER_INVALID_ARGUMENT",
    );
  });
});

describe("recovery and keychain specifics", () => {
  test("a mistyped recovery code is reported as such, and tries no key", async () => {
    const { created, engagementId, deps } = await newEngagement();
    const code = created.recoveryCode ?? "";
    // A changed checksum character always fails the checksum.
    const typo = `${code.slice(0, -1)}${code.endsWith("0") ? "1" : "0"}`;
    expectErr(
      await unlockEngagementKeys(
        engagementId,
        created.wraps,
        { kind: "recovery", code: typo },
        deps,
      ),
      "USER_INVALID_ARGUMENT",
    );
  });

  test("a keychain without the engagement's KEK is USER_NOT_FOUND", async () => {
    const { created, engagementId, deps } = await newEngagement();
    const empty = { ...deps, keyStore: memoryKeyStore() };
    expectErr(
      await unlockEngagementKeys(engagementId, created.wraps, KEYCHAIN, empty),
      "USER_NOT_FOUND",
    );
  });

  test("an unreachable keychain is INTERNAL_KEYCHAIN_UNAVAILABLE", async () => {
    const { created, engagementId, deps } = await newEngagement();
    const headless = { ...deps, keyStore: memoryKeyStore({ available: false }) };
    expectErr(
      await unlockEngagementKeys(engagementId, created.wraps, KEYCHAIN, headless),
      "INTERNAL_KEYCHAIN_UNAVAILABLE",
    );
  });

  test("a garbled KEK in the keychain does not unlock", async () => {
    const { created, engagementId, deps, keyStore } = await newEngagement();
    unwrap(await keyStore.set(kekEntryName(engagementId), "garbled!"));
    expectErr(
      await unlockEngagementKeys(engagementId, created.wraps, KEYCHAIN, deps),
      "SECURITY_DECRYPT_FAILED",
    );
  });
});
