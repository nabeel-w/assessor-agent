import { describe, expect, test } from "bun:test";
import { ARGON2ID_PARAMS, Argon2idParams } from "@aa/core";
import fc from "fast-check";
import { columnAssociatedData } from "#src/ad.ts";
import { type AeadKey, open, seal } from "#src/aead.ts";
import { ARGON2_SALT_BYTES, argon2id, derivePassphraseKey } from "#src/argon2.ts";
import { randomBytes } from "#src/random.ts";
import { ARGON2ID_TEST_COST } from "./support/argon2-fast.ts";
import { expectErr, hex, toHex, unwrap, utf8 } from "./support/bytes.ts";

const ad = columnAssociatedData({
  table: "engagement",
  column: "dk",
  rowId: "1",
  schemaVersion: 1,
});

/** True if `b` opens what `a` sealed, which holds exactly when they are the same key. */
async function interoperate(a: AeadKey, b: AeadKey): Promise<boolean> {
  return (await open(b, unwrap(await seal(a, utf8("probe"), ad)), ad)).ok;
}

describe("Argon2id known answer", () => {
  test("RFC 9106, section 5.3 (Argon2id, version 0x13)", () => {
    const tag = argon2id({
      password: hex("01".repeat(32)),
      salt: hex("02".repeat(16)),
      secret: hex("03".repeat(8)),
      associatedData: hex("04".repeat(12)),
      cost: { memoryKiB: 32, passes: 3, parallelism: 4 },
      tagLength: 32,
    });
    expect(toHex(tag)).toBe("0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
  });
});

describe("argon2id with the test-only cost", () => {
  const inputs = fc.record({
    password: fc.uint8Array({ maxLength: 64 }).map((b) => new Uint8Array(b)),
    salt: fc.uint8Array({ minLength: 16, maxLength: 16 }).map((b) => new Uint8Array(b)),
  });

  test("is deterministic, and any change to password or salt changes the output", () => {
    fc.assert(
      fc.property(inputs, fc.nat(), ({ password, salt }, n) => {
        const derive = (p: Uint8Array<ArrayBuffer>, s: Uint8Array<ArrayBuffer>) =>
          toHex(argon2id({ password: p, salt: s, cost: ARGON2ID_TEST_COST, tagLength: 32 }));
        const base = derive(password, salt);
        expect(derive(password.slice(), salt.slice())).toBe(base);
        const otherSalt = salt.slice();
        otherSalt[n % 16] = (otherSalt[n % 16] ?? 0) ^ 0x01;
        expect(derive(password, otherSalt)).not.toBe(base);
        const longer = new Uint8Array(password.byteLength + 1);
        longer.set(password);
        expect(derive(longer, salt)).not.toBe(base);
      }),
      { numRuns: 200 },
    );
  });
});

describe("derivePassphraseKey", () => {
  const salt = randomBytes(ARGON2_SALT_BYTES);

  test(
    "the same passphrase and salt give the same key; another passphrase or salt does not",
    async () => {
      const key = unwrap(await derivePassphraseKey("correct horse battery staple", salt));
      const again = unwrap(await derivePassphraseKey("correct horse battery staple", salt.slice()));
      const otherPassphrase = unwrap(
        await derivePassphraseKey("correct horse battery stapler", salt),
      );
      const otherSalt = unwrap(
        await derivePassphraseKey("correct horse battery staple", randomBytes(ARGON2_SALT_BYTES)),
      );
      expect(await interoperate(key, again)).toBe(true);
      expect(await interoperate(key, otherPassphrase)).toBe(false);
      expect(await interoperate(key, otherSalt)).toBe(false);
    },
    { timeout: 30_000 },
  );

  test(
    "composed and decomposed forms of the same text give the same key (NFC)",
    async () => {
      const composed = unwrap(await derivePassphraseKey("café crème", salt));
      const decomposed = unwrap(await derivePassphraseKey("café crème", salt));
      expect(await interoperate(composed, decomposed)).toBe(true);
    },
    { timeout: 30_000 },
  );

  test("a passphrase with a lone surrogate is refused, not collapsed to U+FFFD", async () => {
    // TextEncoder would encode both of these (and "pass\uFFFDword") to the same bytes.
    for (const passphrase of ["pass\uD800word", "pass\uDC00word", "\uD83D", "end\uDFFF"]) {
      expectErr(await derivePassphraseKey(passphrase, salt), "USER_INVALID_ARGUMENT");
    }
  });

  test("the test-only cost can never be selected: it is refused", async () => {
    expectErr(await derivePassphraseKey("x", salt, ARGON2ID_TEST_COST), "SECURITY_REFUSED");
  });

  test("costs below the spec's floor or above the ceilings are refused", async () => {
    for (const params of [
      { ...ARGON2ID_PARAMS, memoryKiB: ARGON2ID_PARAMS.memoryKiB - 1 },
      { ...ARGON2ID_PARAMS, passes: ARGON2ID_PARAMS.passes - 1 },
      { ...ARGON2ID_PARAMS, parallelism: 0 },
      { ...ARGON2ID_PARAMS, memoryKiB: 262_144 + 1 },
      { ...ARGON2ID_PARAMS, passes: 9 },
      { ...ARGON2ID_PARAMS, parallelism: 9 },
    ]) {
      expectErr(await derivePassphraseKey("x", salt, params), "SECURITY_REFUSED");
    }
  });

  test("reassigning the shared schema's safeParse cannot let a weak cost through", async () => {
    const original = Argon2idParams.safeParse;
    const accepting = ((value: unknown) => ({ success: true, data: value })) as never;
    Object.assign(Argon2idParams, { safeParse: accepting });
    try {
      expectErr(await derivePassphraseKey("x", salt, ARGON2ID_TEST_COST), "SECURITY_REFUSED");
    } finally {
      Object.assign(Argon2idParams, { safeParse: original });
    }
  });

  test("each cost field is read once: a getter cannot pass, then weaken", async () => {
    let reads = 0;
    const params = {
      ...ARGON2ID_PARAMS,
      get passes() {
        reads++;
        return reads === 1 ? 1 : ARGON2ID_PARAMS.passes;
      },
    };
    expectErr(await derivePassphraseKey("x", salt, params), "SECURITY_REFUSED");
    expect(reads).toBe(1);
  });

  test("salts that are not 16 bytes are refused", async () => {
    for (const length of [0, 8, 15, 17, 32]) {
      expectErr(await derivePassphraseKey("x", randomBytes(length)), "SECURITY_REFUSED");
    }
  });
});
