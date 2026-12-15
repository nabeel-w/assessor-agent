import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { SHA256_BYTES, sha256, sha256Of } from "#src/digest.ts";

describe("SHA-256", () => {
  test("known answers (FIPS 180-4 examples)", () => {
    expect(sha256Of(new TextEncoder().encode("abc")).toHex()).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Of(new Uint8Array()).toHex()).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Of(new Uint8Array()).byteLength).toBe(SHA256_BYTES);
  });

  test("fast-check: hashing in pieces equals hashing at once", () => {
    fc.assert(
      fc.property(fc.array(fc.uint8Array()), (pieces) => {
        const hasher = sha256();
        for (const piece of pieces) hasher.update(piece);
        const whole = Uint8Array.from(pieces.flatMap((piece) => [...piece]));
        expect(hasher.digest()).toEqual(sha256Of(whole));
      }),
    );
  });
});
