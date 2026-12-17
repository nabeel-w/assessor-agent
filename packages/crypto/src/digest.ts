import type { DigestPort } from "@aa/core";

/** SHA-256 digests, through `Bun.CryptoHasher` (BUILD-SPEC, Package decisions). */
export const SHA256_BYTES = 32;

/** An incremental SHA-256: feed it pieces, then take the digest once. */
export interface Sha256 {
  update(bytes: Uint8Array): void;
  digest(): Uint8Array<ArrayBuffer>;
}

export function sha256(): Sha256 {
  const hasher = new Bun.CryptoHasher("sha256");
  return {
    update: (bytes) => void hasher.update(bytes),
    digest: () => new Uint8Array(hasher.digest()),
  };
}

/** The SHA-256 digest of `bytes`. */
export function sha256Of(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const hasher = sha256();
  hasher.update(bytes);
  return hasher.digest();
}

/** The `DigestPort` of `@aa/core`, for packages that check a digest without crypto of their own. */
export const sha256Digest: DigestPort = { sha256: (bytes) => sha256Of(bytes).toHex() };
