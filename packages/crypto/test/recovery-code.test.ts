import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import fc from "fast-check";
import { KEY_BYTES } from "#src/key-material.ts";
import { formatRecoveryCode, isRecoveryCode, parseRecoveryCode } from "#src/recovery-code.ts";
import { expectErr, toHex, unwrap } from "./support/bytes.ts";

const key = fc
  .uint8Array({ minLength: KEY_BYTES, maxLength: KEY_BYTES })
  .map((b) => new Uint8Array(b));

describe("recovery code", () => {
  test("is 17 groups of four uppercase hex digits", () => {
    const code = formatRecoveryCode(new Uint8Array(KEY_BYTES).fill(0xab));
    expect(code).toMatch(/^[0-9A-F]{4}(?:-[0-9A-F]{4}){16}$/);
    expect(code.startsWith("ABAB-ABAB")).toBe(true);
  });

  test("checksums with SHA-256: the last group is its first two bytes", () => {
    const bytes = new Uint8Array(KEY_BYTES).fill(0x11);
    // node:crypto here is an independent reference for the Bun.CryptoHasher digest.
    const digest = createHash("sha256").update(bytes).digest();
    expect(formatRecoveryCode(bytes).slice(-4)).toBe(toHex(digest.subarray(0, 2)).toUpperCase());
  });

  test("a key of another length is a programmer error, never a short code", () => {
    for (const length of [0, KEY_BYTES - 1, KEY_BYTES + 1]) {
      expect(() => formatRecoveryCode(new Uint8Array(length))).toThrow(TypeError);
    }
  });

  test("property: parsing a formatted code gives the key back, in any case and spacing", () => {
    fc.assert(
      fc.property(key, (bytes) => {
        const code = formatRecoveryCode(bytes);
        expect(toHex(unwrap(parseRecoveryCode(code)))).toBe(toHex(bytes));
        const retyped = ` ${code.toLowerCase().replaceAll("-", "  ")}\n`;
        expect(toHex(unwrap(parseRecoveryCode(retyped)))).toBe(toHex(bytes));
      }),
      { numRuns: 200 },
    );
  });

  test("property: any change to one checksum digit is caught", () => {
    fc.assert(
      fc.property(
        key,
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 1, max: 15 }),
        (bytes, at, by) => {
          const code = formatRecoveryCode(bytes);
          const i = code.length - 1 - at;
          const digit = ((Number.parseInt(code[i] ?? "0", 16) + by) % 16).toString(16);
          const typo = `${code.slice(0, i)}${digit}${code.slice(i + 1)}`;
          expectErr(parseRecoveryCode(typo), "USER_INVALID_ARGUMENT");
        },
      ),
    );
  });

  test("a changed key digit is caught by the checksum", () => {
    const code = formatRecoveryCode(new Uint8Array(KEY_BYTES).fill(0x11));
    expectErr(parseRecoveryCode(`2${code.slice(1)}`), "USER_INVALID_ARGUMENT");
  });

  test.each([
    ["empty", ""],
    ["one digit short", "0".repeat(67)],
    ["one digit long", "0".repeat(69)],
    ["a non-hex letter", `G${"0".repeat(67)}`],
    ["punctuation", `${"0".repeat(66)}.0`],
  ])("refuses %s", (_, code) => {
    expectErr(parseRecoveryCode(code), "USER_INVALID_ARGUMENT");
  });
});

describe("isRecoveryCode", () => {
  test("property: true for a formatted code in any form parseRecoveryCode takes", () => {
    fc.assert(
      fc.property(key, (bytes) => {
        const code = formatRecoveryCode(bytes);
        expect(isRecoveryCode(code)).toBe(true);
        expect(isRecoveryCode(code.toLowerCase().replaceAll("-", " "))).toBe(true);
        expect(isRecoveryCode(code.replaceAll("-", ""))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  test("false for 68 hex digits whose checksum does not hold, such as a digest and a year", () => {
    const code = formatRecoveryCode(new Uint8Array(KEY_BYTES).fill(0x22));
    const wrongChecksum = `${code.slice(0, -4)}${code.endsWith("0000") ? "0001" : "0000"}`;
    for (const text of [wrongChecksum, `${"ab".repeat(32)} 2026`, "ABCD".repeat(17), "x"]) {
      expect(isRecoveryCode(text)).toBe(false);
    }
  });
});
