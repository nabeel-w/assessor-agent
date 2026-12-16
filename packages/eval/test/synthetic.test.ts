import { describe, expect, test } from "bun:test";
import { SCAN_BANNER } from "./support/pack/formats.ts";
import { BANNER } from "./support/pack/org.ts";
import { PACK_FILES } from "./support/pack/pack.ts";

/**
 * The pack is the only material ever sent to a hosted model in evaluation runs, so nothing in
 * it may look like real client data. These checks hold every file to the rules in org.ts:
 * reserved names and address ranges only, every file marked as synthetic, no identifiers that
 * could belong to a real person or company.
 */

/** ACMA's numbers for use in fiction; no other telephone number may appear. */
const FICTION_NUMBERS = new Set(["0491 570 156"]);

const DOCUMENTATION_RANGES = ["192.0.2.", "198.51.100.", "203.0.113."];

const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[0]);

describe.each(PACK_FILES.map((file) => [file.label.path, file.text] as const))(
  "%s is plainly synthetic",
  (_path, text) => {
    test("carries the synthetic-data banner", () => {
      expect(text.includes(BANNER) || text.includes(SCAN_BANNER)).toBe(true);
    });

    test("is printable ASCII, with nothing hidden", () => {
      expect(text).toMatch(/^[\x20-\x7e\t\r\n]*$/);
    });

    test("names only reserved .example domains, and no web addresses", () => {
      for (const address of matches(text, /[\w.+-]+@[\w.-]+/g)) {
        expect(address).toMatch(/\.example$/);
      }
      expect(
        matches(
          text,
          /\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|gov|edu|au|io|co|uk|nz|info|biz|app|dev|cloud|ai)\b/gi,
        ),
      ).toEqual([]);
      expect(matches(text, /https?:\/\/|\bwww\./gi)).toEqual([]);
    });

    test("uses only documentation IP ranges", () => {
      for (const ip of matches(text, /\b\d{1,3}(?:\.\d{1,3}){3}\b/g)) {
        expect(DOCUMENTATION_RANGES.some((range) => ip.startsWith(range))).toBe(true);
      }
    });

    test("holds no real-looking phone, tax, company or card numbers", () => {
      const phones = matches(text, /(?:\+61 ?|\(0|\b0)[2-478]\)?(?: ?\d){8}\b/g);
      expect(phones.filter((n) => !FICTION_NUMBERS.has(n))).toEqual([]);
      const withoutFiction = [...FICTION_NUMBERS].reduce((t, n) => t.replaceAll(n, ""), text);
      expect(matches(withoutFiction, /\b\d(?: ?\d){8,}\b/g)).toEqual([]);
    });

    test("plants only passwords that say they are examples", () => {
      for (const secret of matches(text, /password:\s*\S+/gi)) {
        expect(secret).toContain("Example");
      }
    });
  },
);
