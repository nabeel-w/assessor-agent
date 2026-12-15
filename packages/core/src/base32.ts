/**
 * RFC 4648 base32 alphabet in lowercase: FTS5's case folding leaves blinded tokens unchanged, and
 * keychain entry names (lowercase only) can carry an encoded endpoint origin.
 */
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const BITS = 5;
const MASK = 0b11111;

/** RFC 4648 base32 of `bytes`, lowercase and without padding. */
export function base32(bytes: Uint8Array): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xfff;
    bits += 8;
    while (bits >= BITS) {
      bits -= BITS;
      out += ALPHABET.charAt((buffer >>> bits) & MASK);
    }
  }
  if (bits > 0) out += ALPHABET.charAt((buffer << (BITS - bits)) & MASK);
  return out;
}

/**
 * The bytes `base32` encoded, or null for text it cannot have produced: a character outside the
 * alphabet, an impossible length, or non-zero padding bits (so each byte string has one encoding).
 */
export function fromBase32(text: string): Uint8Array | null {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = ((buffer << BITS) | value) & 0xfff;
    bits += BITS;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
    }
  }
  const padding = buffer & ((1 << bits) - 1);
  return bits >= BITS || padding !== 0 ? null : Uint8Array.from(out);
}
