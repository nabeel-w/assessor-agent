import { BlobId, map, type Result } from "@aa/core";
import type { Branded } from "#src/brand.ts";
import { AEAD_USAGES, AES_256_GCM, deriveSubkey, type RootKey } from "#src/kdf.ts";

/**
 * A non-extractable AES-256-GCM key for one evidence blob, used only by STREAM file encryption
 * (stream.ts) with its structured nonces. It is a different type from `AeadKey`, so it cannot be
 * passed to `seal`, which picks random nonces: each key is used under exactly one nonce scheme.
 */
export type FileKey = Branded<CryptoKey, "FileKey">;

/** The blob id, checked at run time: a cast can forge the brand, and the label must not vary. */
function requireBlobId(blobId: BlobId): BlobId {
  if (!BlobId.safeParse(blobId).success) throw new TypeError("blobId has an invalid format");
  return blobId;
}

/** `file/<blob-id>` (BUILD-SPEC, Key hierarchy). Throws TypeError on an invalid blob id. */
export const fileKeyLabel = (blobId: BlobId): string => `file/${requireBlobId(blobId)}`;

/** The file subkey of DK for one blob: HKDF(DK, `file/<blob-id>`). */
export async function deriveFileKey(root: RootKey, blobId: BlobId): Promise<Result<FileKey>> {
  const key = await deriveSubkey(root, fileKeyLabel(blobId), AES_256_GCM, AEAD_USAGES);
  return map(key, (cryptoKey) => cryptoKey as FileKey);
}
