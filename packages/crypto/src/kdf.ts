import { aaError, fromPromise, map, type Result } from "@aa/core";
import { IDENTIFIER, requireMatch } from "#src/ad.ts";
import type { AeadKey } from "#src/aead.ts";
import type { Branded } from "#src/brand.ts";
import { importSecretKey, subtle } from "#src/key-material.ts";

/** A non-extractable HKDF-SHA256 input key: the engagement data key (DK). */
export type RootKey = Branded<CryptoKey, "RootKey">;

/** The `info` label that makes each subkey of DK distinct (BUILD-SPEC, Key hierarchy). */
export type HkdfLabel = Branded<string, "HkdfLabel">;

/**
 * Labels of the AEAD subkeys of DK that `seal` and `open` use. Every part is validated at run
 * time; an invalid one throws TypeError, as a programmer error. File keys (`file/<blob-id>`,
 * file-key.ts) and the index token key (`index/tokens`, blind.ts) have their own key types and
 * derivations, so neither can be used with `seal`.
 */
export const aeadKeyLabel = {
  row: (table: string): HkdfLabel => `row/${requireMatch(table, IDENTIFIER, "table")}` as HkdfLabel,
  vectors: "index/vectors" as HkdfLabel,
  /** Seals the audit signing key's seed (audit-key.ts). */
  auditSigning: "audit/signing" as HkdfLabel,
} as const;

/** The algorithms a subkey of DK can take. */
export const AES_256_GCM = { name: "AES-GCM", length: 256 } as const;
export const HMAC_SHA256 = { name: "HMAC", hash: "SHA-256", length: 256 } as const;
type SubkeyAlgorithm = typeof AES_256_GCM | typeof HMAC_SHA256;
type SubkeyUsage = "encrypt" | "decrypt" | "sign";
export const AEAD_USAGES: SubkeyUsage[] = ["encrypt", "decrypt"];

/** DK is uniformly random, so no salt is needed (RFC 5869, section 3.1): HKDF uses zeros. */
const NO_SALT = new Uint8Array(0);
const DERIVE_FAILED = aaError("INTERNAL_UNEXPECTED", "Key derivation failed");

/** Imports 32 bytes as the HKDF root key. The caller should zeroise `bytes` afterwards. */
export async function importRootKey(bytes: Uint8Array<ArrayBuffer>): Promise<Result<RootKey>> {
  const key = await importSecretKey(bytes, "HKDF", ["deriveKey"]);
  return map(key, (cryptoKey) => cryptoKey as RootKey);
}

/**
 * HKDF-SHA256(root, salt, info) expanded to a non-extractable 256-bit key of `algorithm`: the
 * first 32 bytes of the RFC 5869 output. The key bytes never enter JavaScript memory.
 */
function hkdfKey(
  root: RootKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  algorithm: SubkeyAlgorithm,
  usages: SubkeyUsage[],
): Promise<Result<CryptoKey>> {
  const params = { name: "HKDF", hash: "SHA-256", salt, info };
  return fromPromise(subtle.deriveKey(params, root, algorithm, false, usages), () => DERIVE_FAILED);
}

/** HKDF-SHA256(root, salt, info) as a non-extractable AES-256-GCM key. */
export async function hkdfAeadKey(
  root: RootKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
): Promise<Result<AeadKey>> {
  const key = await hkdfKey(root, salt, info, AES_256_GCM, AEAD_USAGES);
  return map(key, (cryptoKey) => cryptoKey as AeadKey);
}

/** The subkey of DK for a label, as a key of `algorithm`. Callers brand the result. */
export function deriveSubkey(
  root: RootKey,
  label: string,
  algorithm: SubkeyAlgorithm,
  usages: SubkeyUsage[],
): Promise<Result<CryptoKey>> {
  return hkdfKey(root, NO_SALT, new TextEncoder().encode(label), algorithm, usages);
}

/** `row/<table>`, where the table is an identifier, as `aeadKeyLabel.row` builds it. */
const ROW_LABEL = new RegExp(`^row/${IDENTIFIER.source.slice(1, -1)}$`);
const FIXED_AEAD_LABELS: ReadonlySet<string> = new Set([
  aeadKeyLabel.vectors,
  aeadKeyLabel.auditSigning,
]);

/**
 * Throws TypeError unless `label` is one `aeadKeyLabel` builds, so a cast cannot turn
 * `deriveAeadKey` into a derivation of a file key (`file/<blob-id>`) or the index token key
 * (`index/tokens`).
 */
function requireAeadLabel(label: string): string {
  if (!FIXED_AEAD_LABELS.has(label) && !ROW_LABEL.test(label)) {
    throw new TypeError("label is not an AEAD subkey label");
  }
  return label;
}

/** The AEAD subkey of DK for `label`; any label `aeadKeyLabel` does not build throws TypeError. */
export function deriveAeadKey(root: RootKey, label: HkdfLabel): Promise<Result<AeadKey>> {
  return hkdfAeadKey(root, NO_SALT, new TextEncoder().encode(requireAeadLabel(label)));
}
