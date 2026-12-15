import { aaError, err, fromPromise, map, normaliseToken, type Result } from "@aa/core";
import { base32 } from "#src/base32.ts";
import type { Branded } from "#src/brand.ts";
import { deriveSubkey, HMAC_SHA256, type RootKey } from "#src/kdf.ts";
import { subtle } from "#src/key-material.ts";

/** A non-extractable HMAC-SHA-256 key that only blinds search tokens: HKDF(DK, `index/tokens`). */
export type IndexKey = Branded<CryptoKey, "IndexKey">;

/** A search token as stored in the FTS5 index: 13 lowercase base32 characters (65 bits). */
export type BlindedToken = Branded<string, "BlindedToken">;
export const BLINDED_TOKEN_CHARS = 13;

const INDEX_TOKENS_LABEL = "index/tokens";
const EMPTY_TOKEN = aaError("USER_INVALID_ARGUMENT", "A search token must not be empty");
const BLIND_FAILED = aaError("INTERNAL_UNEXPECTED", "Token blinding failed");

/** The index token key of an engagement. Each engagement's DK gives a different one. */
export async function deriveIndexKey(root: RootKey): Promise<Result<IndexKey>> {
  const key = await deriveSubkey(root, INDEX_TOKENS_LABEL, HMAC_SHA256, ["sign"]);
  return map(key, (cryptoKey) => cryptoKey as IndexKey);
}

/**
 * `base32(HMAC-SHA256(index key, normalised token))`, first 13 characters (BUILD-SPEC,
 * Encryption formats, Search tokens). The token is normalised with `normaliseToken` first, so
 * indexing and querying blind the same word the same way. Deterministic per key, so equal tokens
 * are linkable inside one engagement (the spec's accepted leakage) but not across engagements.
 */
export async function blindToken(key: IndexKey, token: string): Promise<Result<BlindedToken>> {
  const normalised = normaliseToken(token);
  if (normalised.length === 0) return err(EMPTY_TOKEN);
  const message = new TextEncoder().encode(normalised);
  const mac = await fromPromise(subtle.sign("HMAC", key, message), () => BLIND_FAILED);
  return map(
    mac,
    (digest) => base32(new Uint8Array(digest)).slice(0, BLINDED_TOKEN_CHARS) as BlindedToken,
  );
}
