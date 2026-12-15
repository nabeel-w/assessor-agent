import { aaError, err, ok, type Result } from "@aa/core";
import { constantTimeEqual, SHA256_BYTES } from "@aa/crypto";

/**
 * The plaintext sealed into one encrypted cell:
 *
 *   binding (32 bytes) || JSON of the value || 0x00 padding
 *
 * `binding` is the SHA-256 of the row's clear columns (codec.ts), so a clear column changed on
 * disk no longer matches what was sealed. The padding hides the value's exact length, which
 * AES-GCM would otherwise keep: the JSON is padded to a size class, so `null`, a number and a
 * short string all seal to the same size, and longer text shows only its class. JSON never holds
 * a raw NUL byte (JSON.stringify escapes it), so the first NUL ends the value unambiguously.
 *
 * Size classes, chosen to bound the overhead while leaking little:
 * - up to 32 bytes: 32 (every number, absent value, enum state and short name);
 * - up to 1 KiB: the next power of two (64 … 1024), so names and paths show one of six classes
 *   and the overhead is under 2x and at most 512 bytes;
 * - above 1 KiB: the next multiple of 1 KiB, so long text such as a chunk shows its length to
 *   the KiB (the granularity its evidence file and search index already give away) at under
 *   1 KiB of overhead.
 * A column may raise its floor (a larger class that every value of the column fits), so that a
 * field from a small set, such as a media type, seals to one size whatever its value.
 */
export const MIN_PADDED_BYTES = 32;
const POWER_OF_TWO_LIMIT = 1024;
const LARGE_STEP = 1024;

const MALFORMED = aaError("SECURITY_TAMPER_DETECTED", "A stored value is malformed");
const UNBOUND = aaError("SECURITY_TAMPER_DETECTED", "A stored row was changed on disk");

/** The size class of a `length`-byte value in a column whose floor is `floor`. */
export function paddedLength(length: number, floor = MIN_PADDED_BYTES): number {
  if (length <= floor) return floor;
  if (length > POWER_OF_TWO_LIMIT) return Math.ceil(length / LARGE_STEP) * LARGE_STEP;
  let size = MIN_PADDED_BYTES;
  while (size < length) size *= 2;
  return size;
}

/** True when `floor` is itself a size class, so it can be a column's floor. */
export const isSizeClass = (floor: number): boolean =>
  Number.isSafeInteger(floor) && floor >= MIN_PADDED_BYTES && paddedLength(floor) === floor;

/** `binding || value || padding`, as one buffer for the caller to seal and zeroise. */
export function frameCell(
  binding: Uint8Array,
  value: Uint8Array,
  floor: number,
): Uint8Array<ArrayBuffer> {
  const framed = new Uint8Array(SHA256_BYTES + paddedLength(value.byteLength, floor));
  framed.set(binding);
  framed.set(value, SHA256_BYTES);
  return framed;
}

/**
 * The value inside an opened cell (a view into `framed`). The binding must be this row's and the
 * padding canonical: the size class of the value, all zero bytes. Anything else is
 * SECURITY_TAMPER_DETECTED.
 */
export function unframeCell(
  framed: Uint8Array,
  binding: Uint8Array,
  floor: number,
): Result<Uint8Array> {
  if (framed.byteLength < SHA256_BYTES + MIN_PADDED_BYTES) return err(MALFORMED);
  if (!constantTimeEqual(framed.subarray(0, SHA256_BYTES), binding)) return err(UNBOUND);
  const body = framed.subarray(SHA256_BYTES);
  const end = body.indexOf(0) === -1 ? body.byteLength : body.indexOf(0);
  const padding = body.subarray(end);
  const canonical = end > 0 && body.byteLength === paddedLength(end, floor);
  if (!canonical || padding.some((byte) => byte !== 0)) return err(MALFORMED);
  return ok(body.subarray(0, end));
}
