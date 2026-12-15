import { aaError, err, fromPromise, type Result } from "@aa/core";

/** Every symmetric key in the key hierarchy is 256 bits (BUILD-SPEC, Key hierarchy). */
export const KEY_BYTES = 32;

/** The Web Crypto API; only this package may use it (BUILD-SPEC P7, guardrail 4). */
export const subtle = globalThis.crypto.subtle;

const KEY_FAILED = aaError("INTERNAL_UNEXPECTED", "Key import failed");

/**
 * Imports 32 bytes of key material as a non-extractable `CryptoKey`, so its bytes can never be
 * read back out. The caller still owns `bytes` and should zeroise them once the key is imported.
 */
export async function importSecretKey(
  bytes: Uint8Array<ArrayBuffer>,
  algorithm: "AES-GCM" | "HKDF",
  usages: readonly ("encrypt" | "decrypt" | "deriveKey")[],
): Promise<Result<CryptoKey>> {
  if (bytes.byteLength !== KEY_BYTES) {
    return err(aaError("INTERNAL_UNEXPECTED", "Key material must be 32 bytes"));
  }
  return fromPromise(
    subtle.importKey("raw", bytes, algorithm, false, [...usages]),
    () => KEY_FAILED,
  );
}
