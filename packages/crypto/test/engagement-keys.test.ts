import { describe, expect, test } from "bun:test";
import {
  ARGON2ID_PARAMS,
  EngagementId,
  EngagementKeyWraps,
  KEY_WRAPS_FORMAT_VERSION,
  memoryKeyStore,
  ok,
} from "@aa/core";
import fc from "fast-check";
import { importAeadKey } from "#src/aead.ts";
import {
  createEngagementKeys,
  MIN_PASSPHRASE_LENGTH,
  type PassphraseKdf,
} from "#src/engagement-keys.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { importAndWipe, unwrapDataKey } from "#src/key-wrap.ts";
import { unlockEngagementKeys, unlockWithFallback } from "#src/unlock-keys.ts";
import { expectErr, unwrap } from "./support/bytes.ts";
import { newEngagement, PASSPHRASE, sameDataKey, unlockKeys } from "./support/engagement.ts";

describe("createEngagementKeys", () => {
  test("wraps DK three ways, with the spec's Argon2id cost and a fresh salt", async () => {
    const { created, counter } = await newEngagement();
    const { wraps } = created;
    expect(EngagementKeyWraps.safeParse(wraps).success).toBe(true);
    expect(wraps.formatVersion).toBe(KEY_WRAPS_FORMAT_VERSION);
    expect(wraps.passphrase.argon2id).toEqual(ARGON2ID_PARAMS);
    expect(Uint8Array.fromBase64(wraps.passphrase.salt).byteLength).toBe(16);
    expect(wraps.keychain).toBeDefined();
    expect(wraps.recovery).toBeDefined();
    expect(created.recoveryCode).toMatch(/^[0-9A-F]{4}(?:-[0-9A-F]{4}){16}$/);
    expect(created.keychainError).toBeUndefined();
    expect(counter.calls()).toBe(1);
    expect(counter.params).toEqual([ARGON2ID_PARAMS]);
    expect(created.session.locked).toBe(false);
  });

  test("two engagements get different salts, wraps and data keys", async () => {
    const a = await newEngagement();
    const b = await newEngagement();
    expect(a.created.wraps.passphrase.salt).not.toBe(b.created.wraps.passphrase.salt);
    expect(a.created.recoveryCode).not.toBe(b.created.recoveryCode);
    expect(await sameDataKey(a.created.session, b.created.session)).toBe(false);
  });

  test("makes no recovery wrap when the assessor declines one", async () => {
    const { created, engagementId, deps } = await newEngagement({ recovery: false });
    expect(created.wraps.recovery).toBeUndefined();
    expect(created.recoveryCode).toBeUndefined();
    const secret = { kind: "recovery", code: "00" } as const;
    expectErr(await unlockKeys(engagementId, created.wraps, secret, deps), "USER_NOT_FOUND");
  });

  test("refuses a passphrase shorter than the minimum, counted in code points", async () => {
    const deps = { keyStore: memoryKeyStore() };
    const engagementId = EngagementId.generate();
    const short = "\u{1F511}".repeat(MIN_PASSPHRASE_LENGTH - 1);
    expectErr(
      await createEngagementKeys({ engagementId, passphrase: short }, deps),
      "USER_INVALID_ARGUMENT",
    );
  });

  test("refuses an invalid engagement id", async () => {
    const request = { engagementId: "not-an-id" as EngagementId, passphrase: PASSPHRASE };
    expectErr(
      await createEngagementKeys(request, { keyStore: memoryKeyStore() }),
      "USER_INVALID_ARGUMENT",
    );
  });

  test("the public API always runs the production Argon2id: a passphraseKdf in deps is ignored", async () => {
    const constantKey = unwrap(await importAeadKey(new Uint8Array(KEY_BYTES)));
    const fake = { calls: 0 };
    const passphraseKdf: PassphraseKdf = async () => {
      fake.calls += 1;
      return ok(constantKey);
    };
    // Not an object literal, so the type system lets the extra field through: only the code can
    // refuse it.
    const deps = { keyStore: memoryKeyStore({ available: false }), passphraseKdf };
    const engagementId = EngagementId.generate();
    const created = unwrap(
      await createEngagementKeys({ engagementId, passphrase: PASSPHRASE }, deps),
    );
    // The wrap was made under the real Argon2id key, not the constant one.
    const sealed = Uint8Array.fromBase64(created.wraps.passphrase.sealed);
    expectErr(
      await unwrapDataKey(constantKey, sealed, engagementId, "passphrase"),
      "SECURITY_DECRYPT_FAILED",
    );
    const secret = { kind: "passphrase", passphrase: PASSPHRASE } as const;
    const session = unwrap(await unlockEngagementKeys(engagementId, created.wraps, secret, deps));
    expect(await sameDataKey(created.session, session)).toBe(true);
    const ask = async () => ok(PASSPHRASE);
    const fallback = unwrap(await unlockWithFallback(engagementId, created.wraps, ask, deps));
    expect(fallback.via).toBe("passphrase");
    expect(fake.calls).toBe(0);
  }, 60_000);
});

describe("unlockEngagementKeys: each wrap alone opens DK", () => {
  test("keychain", async () => {
    const { created, engagementId, deps, counter } = await newEngagement();
    const secret = { kind: "keychain" } as const;
    const session = unwrap(await unlockKeys(engagementId, created.wraps, secret, deps));
    expect(await sameDataKey(created.session, session)).toBe(true);
    expect(counter.calls()).toBe(1);
  });

  test("passphrase, with no keychain at all", async () => {
    const { created, engagementId, deps } = await newEngagement();
    const headless = { ...deps, keyStore: memoryKeyStore({ available: false }) };
    const secret = { kind: "passphrase", passphrase: PASSPHRASE } as const;
    const session = unwrap(await unlockKeys(engagementId, created.wraps, secret, headless));
    expect(await sameDataKey(created.session, session)).toBe(true);
  });

  test("recovery code, typed in lowercase with spaces", async () => {
    const { created, engagementId, deps, counter } = await newEngagement();
    const code = (created.recoveryCode ?? "").toLowerCase().replaceAll("-", " ");
    const headless = { ...deps, keyStore: memoryKeyStore({ available: false }) };
    const secret = { kind: "recovery", code } as const;
    const session = unwrap(await unlockKeys(engagementId, created.wraps, secret, headless));
    expect(await sameDataKey(created.session, session)).toBe(true);
    expect(counter.calls()).toBe(1);
  });

  test("passphrases are NFC-normalised: composed and decomposed forms unlock alike", async () => {
    const { created, engagementId, deps } = await newEngagement({ passphrase: "café au lait!" });
    const secret = { kind: "passphrase", passphrase: "café au lait!" } as const;
    expect((await unlockKeys(engagementId, created.wraps, secret, deps)).ok).toBe(true);
  });

  test("property: the same passphrase unlocks, any other fails", async () => {
    const passphrase = fc.string({ minLength: MIN_PASSPHRASE_LENGTH, maxLength: 40 });
    await fc.assert(
      fc.asyncProperty(passphrase, passphrase, async (right, other) => {
        fc.pre(right.normalize("NFC") !== other.normalize("NFC") && other.isWellFormed());
        const { created, engagementId, deps } = await newEngagement({ passphrase: right });
        const unlock = (text: string) =>
          unlockKeys(engagementId, created.wraps, { kind: "passphrase", passphrase: text }, deps);
        expect((await unlock(right)).ok).toBe(true);
        expectErr(await unlock(other), "SECURITY_DECRYPT_FAILED");
      }),
      { numRuns: 25 },
    );
  });
});

describe("importAndWipe", () => {
  test("zeroises the key bytes on success and on failure", async () => {
    const good = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
    expect(
      (await importAndWipe(good, async (bytes) => ({ ok: true, value: bytes.length }))).ok,
    ).toBe(true);
    expect(good.every((byte) => byte === 0)).toBe(true);
    const bad = Uint8Array.from({ length: 32 }, () => 7);
    await expect(
      importAndWipe(bad, async () => {
        throw new Error("import failed");
      }),
    ).rejects.toThrow("import failed");
    expect(bad.every((byte) => byte === 0)).toBe(true);
  });
});

describe("EngagementSession.lock", () => {
  test("drops DK: no key is handed out afterwards, and locking twice is harmless", async () => {
    const { created } = await newEngagement();
    const { session } = created;
    expect(session.rootKey().ok).toBe(true);
    session.lock();
    session.lock();
    expect(session.locked).toBe(true);
    expectErr(session.rootKey(), "USER_ENGAGEMENT_LOCKED");
  });
});
