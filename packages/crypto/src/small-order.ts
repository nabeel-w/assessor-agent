import { KEY_BYTES } from "#src/key-material.ts";

/**
 * The y-coordinates, little-endian with the sign bit clear, of every Ed25519 encoding that
 * decodes to a point of small order (the same list as libsodium's `ge25519_has_small_order`):
 * the identity (order 1), the order-2, order-4 and order-8 points, and the non-canonical
 * encodings y = p (which is 0) and y = p + 1 (which is 1). With either sign bit, these cover all
 * eight small-order points and their non-canonical forms.
 */
const SMALL_ORDER_Y = new Set([
  // y = 0: the two order-4 points.
  "0000000000000000000000000000000000000000000000000000000000000000",
  // y = 1: the identity (order 1).
  "0100000000000000000000000000000000000000000000000000000000000000",
  // The four order-8 points (two y values, each with either sign).
  "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
  "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
  // y = p - 1: the order-2 point.
  "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
  // y = p and y = p + 1: non-canonical forms of y = 0 and y = 1.
  "edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
  "eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
]);

const SIGN_BIT_MASK = 0x7f;

/**
 * True when the first 32 bytes of `encoding` decode to a point of small order. A public key or a
 * signature's R of small order lets a signature verify for any message under RFC 8032's
 * cofactorless check, so both are refused (W3C Web Crypto, Ed25519 verify). The input is public,
 * so the comparison need not be constant time.
 */
export function hasSmallOrder(encoding: Uint8Array): boolean {
  const y = Uint8Array.from(encoding.subarray(0, KEY_BYTES));
  if (y.byteLength !== KEY_BYTES) return false;
  y[KEY_BYTES - 1] = (y[KEY_BYTES - 1] ?? 0) & SIGN_BIT_MASK;
  return SMALL_ORDER_Y.has(Array.from(y, (byte) => byte.toString(16).padStart(2, "0")).join(""));
}
