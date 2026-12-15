import { createHash } from "node:crypto";
import { aaError, err, ok, type Result } from "@aa/core";
import { constantTimeEqual } from "#src/compare.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { zeroise } from "#src/zeroise.ts";

/** Two checksum bytes catch a mistyped code before it is tried as a key. */
const CHECKSUM_BYTES = 2;
const GROUP = 4;
const CODE_HEX = /^[0-9a-f]+$/;

const MISTYPED = aaError("USER_INVALID_ARGUMENT", "Recovery code is mistyped");

const checksum = (key: Uint8Array): Uint8Array<ArrayBuffer> =>
  new Uint8Array(createHash("sha256").update(key).digest().subarray(0, CHECKSUM_BYTES));

/**
 * The printable recovery code for a 32-byte recovery key (BUILD-SPEC, Key hierarchy): the key and
 * a 2-byte SHA-256 checksum as uppercase hex in hyphenated groups of four, 17 groups in all. Hex
 * has no look-alike characters to misread on paper. The string cannot be zeroised; show it once.
 */
export function formatRecoveryCode(key: Uint8Array<ArrayBuffer>): string {
  const hex = `${key.toHex()}${checksum(key).toHex()}`.toUpperCase();
  return hex.match(new RegExp(`.{${GROUP}}`, "g"))?.join("-") ?? "";
}

/**
 * The recovery key in a typed code. Case, spaces and hyphens are ignored. A code of the wrong
 * length, with a non-hex character or a wrong checksum is USER_INVALID_ARGUMENT; the checksum is
 * compared in constant time. The caller zeroises the returned key.
 */
export function parseRecoveryCode(code: string): Result<Uint8Array<ArrayBuffer>> {
  const hex = code.replace(/[\s-]/g, "").toLowerCase();
  if (hex.length !== (KEY_BYTES + CHECKSUM_BYTES) * 2 || !CODE_HEX.test(hex)) return err(MISTYPED);
  const bytes = Uint8Array.fromHex(hex);
  const key = bytes.slice(0, KEY_BYTES);
  const valid = constantTimeEqual(checksum(key), bytes.subarray(KEY_BYTES));
  zeroise(bytes);
  if (valid) return ok(key);
  zeroise(key);
  return err(MISTYPED);
}
