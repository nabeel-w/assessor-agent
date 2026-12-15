import { type EngagementId, KEY_WRAPS_FORMAT_VERSION, map, type Result } from "@aa/core";
import { type AssociatedData, wrapAssociatedData } from "#src/ad.ts";
import { type AeadKey, open, seal } from "#src/aead.ts";
import { zeroise } from "#src/zeroise.ts";

/** The three ways the data key (DK) is wrapped (BUILD-SPEC, Key hierarchy). */
export type WrapKind = "keychain" | "passphrase" | "recovery";

/**
 * Binds a wrap to its engagement, slot and format version, so a wrap moved to another engagement
 * or slot of `engagement.toml` fails to open. Its own encoding, apart from column values.
 */
const wrapAd = (engagementId: EngagementId, kind: WrapKind): AssociatedData =>
  wrapAssociatedData({ engagementId, slot: kind, formatVersion: KEY_WRAPS_FORMAT_VERSION });

/** DK sealed under `key`, as base64 for `engagement.toml`. */
export async function wrapDataKey(
  key: AeadKey,
  dataKey: Uint8Array<ArrayBuffer>,
  engagementId: EngagementId,
  kind: WrapKind,
): Promise<Result<string>> {
  const sealed = await seal(key, dataKey, wrapAd(engagementId, kind));
  return map(sealed, (bytes) => bytes.toBase64());
}

/** DK from a wrap; SECURITY_DECRYPT_FAILED for a wrong key or a changed wrap. Caller zeroises. */
export function unwrapDataKey(
  key: AeadKey,
  wrapped: Uint8Array<ArrayBuffer>,
  engagementId: EngagementId,
  kind: WrapKind,
): Promise<Result<Uint8Array<ArrayBuffer>>> {
  return open(key, wrapped, wrapAd(engagementId, kind));
}

/** Imports raw key bytes with `importer`, then zeroises them on every path. */
export async function importAndWipe<K>(
  bytes: Uint8Array<ArrayBuffer>,
  importer: (bytes: Uint8Array<ArrayBuffer>) => Promise<Result<K>>,
): Promise<Result<K>> {
  try {
    return await importer(bytes);
  } finally {
    zeroise(bytes);
  }
}
