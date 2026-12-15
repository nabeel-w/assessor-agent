import { describe, expect, test } from "bun:test";
import { ARGON2ID_PARAMS } from "#src/kdf-params.ts";
import { EngagementKeyWraps, KEY_WRAPS_FORMAT_VERSION } from "#src/key-wraps.ts";

const valid = {
  formatVersion: KEY_WRAPS_FORMAT_VERSION,
  keychain: "AQID",
  passphrase: {
    argon2id: { ...ARGON2ID_PARAMS },
    salt: "AAAAAAAAAAAAAAAAAAAAAA==",
    sealed: "AQID",
  },
  recovery: "AQID",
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
    ["an unknown field", { ...valid, kek: "AQID" }],
    ["an empty wrap", { ...valid, recovery: "" }],
    ["a wrap that is not base64", { ...valid, keychain: "a b" }],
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
