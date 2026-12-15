import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { KEY_BYTES } from "#src/key-material.ts";
import { formatRecoveryCode, parseRecoveryCode } from "#src/recovery-code.ts";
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
