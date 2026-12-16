import { aaError, err, ok, type Result } from "@aa/core";
import { constantTimeEqual } from "#src/compare.ts";
import { sha256Of } from "#src/digest.ts";
import { KEY_BYTES } from "#src/key-material.ts";
import { zeroise } from "#src/zeroise.ts";

/** Two checksum bytes catch a mistyped code before it is tried as a key. */
const CHECKSUM_BYTES = 2;
const GROUP = 4;
const CODE_HEX = /^[0-9a-f]+$/;

const MISTYPED = aaError("USER_INVALID_ARGUMENT", "Recovery code is mistyped");

/** The first two bytes of SHA-256(key). */
const checksum = (key: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> =>
  sha256Of(key).slice(0, CHECKSUM_BYTES);

/**
 * The printable recovery code for a 32-byte recovery key (BUILD-SPEC, Key hierarchy): the key and
 * a 2-byte SHA-256 checksum as uppercase hex in hyphenated groups of four, 17 groups in all. Hex
 * has no look-alike characters to misread on paper. The string cannot be zeroised; show it once.
 * A key of another length is a programmer error (TypeError), never a short code.
 */
export function formatRecoveryCode(key: Uint8Array<ArrayBuffer>): string {
  if (key.byteLength !== KEY_BYTES) throw new TypeError("A recovery key must be 32 bytes");
  const hex = `${key.toHex()}${checksum(key).toHex()}`.toUpperCase();
  const groups = Array.from({ length: hex.length / GROUP }, (_, i) =>
    hex.slice(i * GROUP, (i + 1) * GROUP),
  );
  return groups.join("-");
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

/**
 * True if `text` is a recovery code whose checksum holds, typed in any form `parseRecoveryCode`
 * takes: the audit log redacts such codes (`redactSecretsDeep`) and leaves other hex alone.
 */
export function isRecoveryCode(text: string): boolean {
  const parsed = parseRecoveryCode(text);
  if (parsed.ok) zeroise(parsed.value);
  return parsed.ok;
}
