import { timingSafeEqual } from "node:crypto";

/**
 * Compares two byte strings in time that depends only on their length, never on where they
 * differ. Lengths are treated as public (tags, hashes and MACs have fixed lengths), so buffers of
 * different lengths return false at once.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}
