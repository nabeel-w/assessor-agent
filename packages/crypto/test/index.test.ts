import { expect, test } from "bun:test";
import * as crypto from "#src/index.ts";

test("index exports the public API", () => {
  for (const name of [
    "columnAssociatedData",
    "importAeadKey",
    "seal",
    "open",
    "SEALED_VERSION",
    "derivePassphraseKey",
    "ARGON2_SALT_BYTES",
    "constantTimeEqual",
    "importRootKey",
    "deriveAeadKey",
    "aeadKeyLabel",
    "KEY_BYTES",
    "randomBytes",
    "generateSigningKeyPair",
    "importSigningKey",
    "importVerifyKey",
    "sign",
    "verify",
    "SIGNATURE_BYTES",
    "zeroise",
  ]) {
    expect(crypto).toHaveProperty(name);
  }
});

test("index does not export the building blocks that bypass nonces, labels or the cost floor", () => {
  for (const name of [
    "gcmEncrypt",
    "gcmDecrypt",
    "hkdfAeadKey",
    "argon2id",
    "subtle",
    "importSecretKey",
  ]) {
    expect(crypto).not.toHaveProperty(name);
  }
});
