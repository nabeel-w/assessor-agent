/** RFC 4648 base32 alphabet in lowercase, so FTS5's case folding leaves tokens unchanged. */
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
