import { randomFillSync } from "node:crypto";

/** Bytes from the operating system's cryptographically secure random generator. */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  return randomFillSync(new Uint8Array(length));
}
