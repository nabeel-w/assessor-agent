import { expect } from "bun:test";
import type { AaErrorCode, Result } from "@aa/core";
import type { AssociatedData } from "#src/ad.ts";

export const hex = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(Buffer.from(text, "hex"));
export const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
export const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

/** Raw bytes as associated data, for known-answer vectors and tamper tests only. */
export const rawAd = (bytes: Uint8Array<ArrayBuffer>): AssociatedData => bytes as AssociatedData;

/** A copy of `bytes` with one bit flipped. */
export function flipBit(bytes: Uint8Array<ArrayBuffer>, bit: number): Uint8Array<ArrayBuffer> {
  const copy = bytes.slice();
  copy[bit >> 3] = (copy[bit >> 3] ?? 0) ^ (1 << (bit & 7));
  return copy;
}

/** The value of an Ok result; fails the test on an Err. */
export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

/** Asserts an Err with the given code. */
export function expectErr<T>(result: Result<T>, code: AaErrorCode): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}
