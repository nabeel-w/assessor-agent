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
    "deriveFileKey",
    "encryptFile",
    "decryptFileTo",
    "FILE_CHUNK_BYTES",
    "STREAM_HEADER_BYTES",
    "deriveIndexKey",
    "blindToken",
    "BLINDED_TOKEN_CHARS",
    "sealVectorShard",
    "openVectorShard",
    "openSignCodes",
    "createAuditSigningKey",
    "openAuditSigningKey",
    "isRecoveryCode",
    "heldUntilLock",
  ]) {
    expect(crypto).toHaveProperty(name);
  }
});

test("index does not export the building blocks that bypass nonces, labels, the cost floor or encryption", () => {
  for (const name of [
    "gcmEncrypt",
    "gcmDecrypt",
    "hkdfAeadKey",
    "argon2id",
    "subtle",
    "importSecretKey",
    "deriveSubkey",
    "encryptFileWithHeader",
    "decryptFile",
    "fileKeyLabel",
    "encodeVectorShard",
    "decodeVectorShard",
  ]) {
    expect(crypto).not.toHaveProperty(name);
  }
});
