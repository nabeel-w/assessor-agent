import { describe, expect, test } from "bun:test";
import { ARGON2_SALT_BYTES, ARGON2ID_PARAMS } from "#src/kdf-params.ts";
import { EngagementKeyWraps, KEY_WRAPS_FORMAT_VERSION, WRAPPED_KEY_BYTES } from "#src/key-wraps.ts";

const bytes = (length: number) => new Uint8Array(length).fill(7).toBase64();
const WRAP = bytes(WRAPPED_KEY_BYTES);

const valid = {
  formatVersion: KEY_WRAPS_FORMAT_VERSION,
  keychain: WRAP,
  passphrase: {
    argon2id: { ...ARGON2ID_PARAMS },
    salt: bytes(ARGON2_SALT_BYTES),
    sealed: WRAP,
  },
  recovery: WRAP,
};

describe("EngagementKeyWraps", () => {
  test("accepts all three wraps, and the passphrase wrap alone", () => {
    expect(EngagementKeyWraps.safeParse(valid).success).toBe(true);
    const { keychain: _k, recovery: _r, ...passphraseOnly } = valid;
    expect(EngagementKeyWraps.safeParse(passphraseOnly).success).toBe(true);
  });

  test.each([
    ["no passphrase wrap", { ...valid, passphrase: undefined }],
    ["another format version", { ...valid, formatVersion: 2 }],
    ["an unknown field", { ...valid, kek: WRAP }],
    ["an empty wrap", { ...valid, recovery: "" }],
    ["a wrap that is not base64", { ...valid, keychain: "a b" }],
    ["a wrap one byte short", { ...valid, recovery: bytes(WRAPPED_KEY_BYTES - 1) }],
    ["a wrap one byte long", { ...valid, keychain: bytes(WRAPPED_KEY_BYTES + 1) }],
    [
      "a passphrase wrap of the wrong length",
      { ...valid, passphrase: { ...valid.passphrase, sealed: bytes(48) } },
    ],
    [
      "a salt of the wrong length",
      { ...valid, passphrase: { ...valid.passphrase, salt: bytes(ARGON2_SALT_BYTES - 1) } },
    ],
    [
      "Argon2id below the floor",
      {
        ...valid,
        passphrase: { ...valid.passphrase, argon2id: { memoryKiB: 64, passes: 1, parallelism: 1 } },
      },
    ],
    ["an extra passphrase field", { ...valid, passphrase: { ...valid.passphrase, hint: "x" } }],
  ])("refuses %s", (_, wraps) => {
    expect(EngagementKeyWraps.safeParse(wraps).success).toBe(false);
  });
});
