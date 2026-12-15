import { aaError, BlobId, fromPromise, map, type Result } from "@aa/core";
import { IDENTIFIER, requireMatch } from "#src/ad.ts";
import type { AeadKey } from "#src/aead.ts";
import type { Branded } from "#src/brand.ts";
import { importSecretKey, subtle } from "#src/key-material.ts";

/** A non-extractable HKDF-SHA256 input key: the engagement data key (DK). */
export type RootKey = Branded<CryptoKey, "RootKey">;

/** The `info` label that makes each subkey of DK distinct (BUILD-SPEC, Key hierarchy). */
export type HkdfLabel = Branded<string, "HkdfLabel">;

/** The blob id, checked at run time: a cast can forge the brand, and the label must not vary. */
function requireBlobId(blobId: BlobId): BlobId {
  if (!BlobId.safeParse(blobId).success) throw new TypeError("blobId has an invalid format");
  return blobId;
}

/**
 * Labels of the AEAD subkeys of DK. Every part is validated at run time; an invalid one throws
 * TypeError, as a programmer error. The index token key (`index/tokens`) is an HMAC key and is
 * added with token blinding (P1-T3).
 */
export const aeadKeyLabel = {
  row: (table: string): HkdfLabel => `row/${requireMatch(table, IDENTIFIER, "table")}` as HkdfLabel,
  file: (blobId: BlobId): HkdfLabel => `file/${requireBlobId(blobId)}` as HkdfLabel,
  vectors: "index/vectors" as HkdfLabel,
} as const;

/** DK is uniformly random, so no salt is needed (RFC 5869, section 3.1): HKDF uses zeros. */
const NO_SALT = new Uint8Array(0);
const DERIVE_FAILED = aaError("INTERNAL_UNEXPECTED", "Key derivation failed");

/** Imports 32 bytes as the HKDF root key. The caller should zeroise `bytes` afterwards. */
export async function importRootKey(bytes: Uint8Array<ArrayBuffer>): Promise<Result<RootKey>> {
  const key = await importSecretKey(bytes, "HKDF", ["deriveKey"]);
  return map(key, (cryptoKey) => cryptoKey as RootKey);
}

/**
 * HKDF-SHA256(root, salt, info) expanded to a non-extractable AES-256-GCM key: the first 32
 * bytes of the RFC 5869 output. The key bytes never enter JavaScript memory.
 */
export function hkdfAeadKey(
  root: RootKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<Result<AeadKey>> {
  const params = { name: "HKDF", hash: "SHA-256", salt, info };
  const derived = subtle.deriveKey(params, root, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  return fromPromise(
    derived.then((key) => key as AeadKey),
    () => DERIVE_FAILED,
  );
}

/** The AEAD subkey of DK for `label`. */
export function deriveAeadKey(root: RootKey, label: HkdfLabel): Promise<Result<AeadKey>> {
  return hkdfAeadKey(root, NO_SALT, new TextEncoder().encode(label));
}
