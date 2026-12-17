import { aaError, err, fromPromise, map, type Result } from "@aa/core";
import type { AssociatedData } from "#src/ad.ts";
import type { Branded } from "#src/brand.ts";
import type { FileKey } from "#src/file-key.ts";
import { importSecretKey, subtle } from "#src/key-material.ts";
import { randomBytes } from "#src/random.ts";

/** A non-extractable AES-256-GCM key. */
export type AeadKey = Branded<CryptoKey, "AeadKey">;

/** Sealed blob: version byte, 96-bit nonce, ciphertext, 128-bit tag (BUILD-SPEC, Columns). */
export const SEALED_VERSION = 1;
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
const HEADER_BYTES = 1 + NONCE_BYTES;

export const DECRYPT_FAILED = aaError("SECURITY_DECRYPT_FAILED", "Decryption failed");
export const ENCRYPT_FAILED = aaError("INTERNAL_UNEXPECTED", "Encryption failed");

/** Imports 32 bytes as an AEAD key. The caller should zeroise `bytes` afterwards. */
export async function importAeadKey(bytes: Uint8Array<ArrayBuffer>): Promise<Result<AeadKey>> {
  const key = await importSecretKey(bytes, "AES-GCM", ["encrypt", "decrypt"]);
  return map(key, (cryptoKey) => cryptoKey as AeadKey);
}

const gcm = (nonce: Uint8Array<ArrayBuffer>, ad: Uint8Array<ArrayBuffer>) => ({
  name: "AES-GCM",
  iv: nonce,
  additionalData: ad,
  tagLength: TAG_BYTES * 8,
});

/**
 * AES-256-GCM with a caller-chosen nonce; returns ciphertext followed by the tag. Only `seal`
 * (random nonces, `AeadKey`) and STREAM (structured nonces, `FileKey`) call it.
 */
export async function gcmEncrypt(
  key: AeadKey | FileKey,
  nonce: Uint8Array<ArrayBuffer>,
  plaintext: Uint8Array<ArrayBuffer>,
  ad: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle.encrypt(gcm(nonce, ad), key, plaintext));
}

/** Inverse of `gcmEncrypt`; rejects when the tag does not verify. */
export async function gcmDecrypt(
  key: AeadKey | FileKey,
  nonce: Uint8Array<ArrayBuffer>,
  ciphertextAndTag: Uint8Array<ArrayBuffer>,
  ad: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle.decrypt(gcm(nonce, ad), key, ciphertextAndTag));
}

/**
 * Encrypts and authenticates `plaintext` bound to `ad`, under a fresh random 96-bit nonce.
 * Random nonces are safe while each key seals far fewer than 2^32 values; per-table row subkeys
 * (`row/<table>`) and per-blob file subkeys keep it so (BUILD-SPEC, Nonce rule).
 */
export async function seal(
  key: AeadKey,
  plaintext: Uint8Array<ArrayBuffer>,
  ad: AssociatedData,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  const nonce = randomBytes(NONCE_BYTES);
  const body = await fromPromise(gcmEncrypt(key, nonce, plaintext, ad), () => ENCRYPT_FAILED);
  return map(body, (ciphertextAndTag) => {
    const sealed = new Uint8Array(HEADER_BYTES + ciphertextAndTag.byteLength);
    sealed[0] = SEALED_VERSION;
    sealed.set(nonce, 1);
    sealed.set(ciphertextAndTag, HEADER_BYTES);
    return sealed;
  });
}

/**
 * Verifies and decrypts a sealed blob. Any change to the blob or the associated data, a wrong
 * key, an unknown version or a short blob all give the same SECURITY_DECRYPT_FAILED error.
 * The plaintext is the caller's to zeroise when it is secret.
 */
export async function open(
  key: AeadKey,
  sealed: Uint8Array<ArrayBuffer>,
  ad: AssociatedData,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  if (sealed.byteLength < HEADER_BYTES + TAG_BYTES || sealed[0] !== SEALED_VERSION) {
    return err(DECRYPT_FAILED);
  }
  const nonce = sealed.slice(1, HEADER_BYTES);
  const body = sealed.subarray(HEADER_BYTES);
  return fromPromise(gcmDecrypt(key, nonce, body, ad), () => DECRYPT_FAILED);
}
