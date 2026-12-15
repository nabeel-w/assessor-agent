import { aaError, andThen, err, fromPromise, map, ok, type Result } from "@aa/core";
import type { Branded } from "#src/brand.ts";
import { KEY_BYTES, subtle } from "#src/key-material.ts";
import { hasSmallOrder } from "#src/small-order.ts";
import { zeroise } from "#src/zeroise.ts";

/** A non-extractable Ed25519 private key (the audit signing key). */
export type SigningKey = Branded<CryptoKey, "SigningKey">;
/** An Ed25519 public key, for verifying chain heads and seals offline. */
export type VerifyKey = Branded<CryptoKey, "VerifyKey">;

/** Ed25519 key material, RFC 8032: a 32-byte secret seed and a 32-byte public key. */
export interface SigningKeyMaterial {
  /** Secret. Seal it under a key of the hierarchy, then zeroise it. */
  readonly seed: Uint8Array<ArrayBuffer>;
  readonly publicKey: Uint8Array<ArrayBuffer>;
}

export const SIGNATURE_BYTES = 64;
const ED25519 = "Ed25519";

/** DER prefix of a PKCS #8 Ed25519 private key (RFC 8410); the 32-byte seed follows it. */
const PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
]);

const KEY_FAILED = aaError("INTERNAL_UNEXPECTED", "Signing key operation failed");
const BAD_PUBLIC_KEY = aaError("SECURITY_TAMPER_DETECTED", "Public key is malformed");
const BAD_SIGNATURE = aaError("SECURITY_TAMPER_DETECTED", "Signature does not verify");

const toBytes = (buffer: ArrayBuffer): Uint8Array<ArrayBuffer> => new Uint8Array(buffer);

/** The seed of a PKCS #8 export, which must be exactly the prefix and 32 bytes. */
function seedOf(pkcs8: Uint8Array<ArrayBuffer>): Result<Uint8Array<ArrayBuffer>> {
  const prefix = pkcs8.subarray(0, PKCS8_PREFIX.byteLength);
  const wellFormed =
    pkcs8.byteLength === PKCS8_PREFIX.byteLength + KEY_BYTES &&
    prefix.every((byte, i) => byte === PKCS8_PREFIX[i]);
  return wellFormed ? ok(pkcs8.slice(PKCS8_PREFIX.byteLength)) : err(KEY_FAILED);
}

/** A fresh Ed25519 key pair. The returned seed is secret; zeroise it once it is sealed. */
export async function generateSigningKeyPair(): Promise<Result<SigningKeyMaterial>> {
  const exported = fromPromise(
    (async () => {
      const pair = (await subtle.generateKey(ED25519, true, ["sign", "verify"])) as CryptoKeyPair;
      const [pkcs8, publicKey] = await Promise.all([
        subtle.exportKey("pkcs8", pair.privateKey),
        subtle.exportKey("raw", pair.publicKey),
      ]);
      return { pkcs8: toBytes(pkcs8), publicKey: toBytes(publicKey) };
    })(),
    () => KEY_FAILED,
  );
  return andThen(await exported, ({ pkcs8, publicKey }) => {
    const seed = seedOf(pkcs8);
    zeroise(pkcs8);
    return map(seed, (secret) => ({ seed: secret, publicKey }));
  });
}

/** Imports a 32-byte seed as a non-extractable signing key. Zeroise `seed` afterwards. */
export async function importSigningKey(seed: Uint8Array<ArrayBuffer>): Promise<Result<SigningKey>> {
  if (seed.byteLength !== KEY_BYTES) return err(KEY_FAILED);
  const pkcs8 = new Uint8Array(PKCS8_PREFIX.byteLength + KEY_BYTES);
  pkcs8.set(PKCS8_PREFIX);
  pkcs8.set(seed, PKCS8_PREFIX.byteLength);
  const key = await fromPromise(
    subtle.importKey("pkcs8", pkcs8, ED25519, false, ["sign"]),
    () => KEY_FAILED,
  );
  zeroise(pkcs8);
  return map(key, (cryptoKey) => cryptoKey as SigningKey);
}

/**
 * Imports a 32-byte public key. Malformed input, and any encoding of a small-order point (under
 * which a forged signature verifies for every message), is SECURITY_TAMPER_DETECTED.
 */
export async function importVerifyKey(
  publicKey: Uint8Array<ArrayBuffer>,
): Promise<Result<VerifyKey>> {
  if (publicKey.byteLength !== KEY_BYTES || hasSmallOrder(publicKey)) return err(BAD_PUBLIC_KEY);
  const key = await fromPromise(
    subtle.importKey("raw", publicKey, ED25519, false, ["verify"]),
    () => BAD_PUBLIC_KEY,
  );
  return map(key, (cryptoKey) => cryptoKey as VerifyKey);
}

/** An Ed25519 signature (RFC 8032, pure, no context) of `message`: 64 bytes. */
export async function sign(
  key: SigningKey,
  message: Uint8Array<ArrayBuffer>,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  const signature = await fromPromise(subtle.sign(ED25519, key, message), () => KEY_FAILED);
  return map(signature, toBytes);
}

/**
 * Ok when `signature` is valid for `message`; otherwise SECURITY_TAMPER_DETECTED. A signature
 * whose R (its first 32 bytes) is a small-order point is refused before verification.
 */
export async function verify(
  key: VerifyKey,
  message: Uint8Array<ArrayBuffer>,
  signature: Uint8Array<ArrayBuffer>,
): Promise<Result<void>> {
  if (signature.byteLength !== SIGNATURE_BYTES || hasSmallOrder(signature)) {
    return err(BAD_SIGNATURE);
  }
  const valid = await fromPromise(
    subtle.verify(ED25519, key, signature, message),
    () => BAD_SIGNATURE,
  );
  return valid.ok && valid.value ? ok(undefined) : err(BAD_SIGNATURE);
}
