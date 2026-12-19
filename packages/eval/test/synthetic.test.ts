import { describe, expect, test } from "bun:test";
import { decodedParts } from "./support/pack/decoded.ts";
import { SCAN_BANNER } from "./support/pack/formats.ts";
import { BANNER } from "./support/pack/org.ts";
import { PACK_FILES } from "./support/pack/pack.ts";

/**
 * The pack is the only material ever sent to a hosted model in evaluation runs, so nothing in
 * it may look like real client data. These checks hold every file to the rules in org.ts:
 * reserved names and address ranges only, every file marked as synthetic, no identifiers that
 * could belong to a real person or company. They read each file's text and, unpacked, every
 * part of a DOCX, XLSX or zip and every email attachment (#125).
 */

/** ACMA's numbers for use in fiction; no other telephone number may appear. */
const FICTION_NUMBERS = new Set(["0491 570 156"]);

const DOCUMENTATION_RANGES = ["192.0.2.", "198.51.100.", "203.0.113."];

/** The last part of a dotted name that is a file's extension, not a domain. */
const FILE_EXTENSIONS = new Set([
  "csv",
  "docx",
  "eml",
  "md",
  "pdf",
  "png",
  "tif",
  "txt",
  "xlsx",
  "zip",
]);

const EMAIL = /[\w.+-]+@[\w.-]+/g;
const IP = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[0]);

/**
 * Dotted names that could be a real host: any not ending in `.example`, once addresses and IPs
 * are set aside, but for a file name or a version number (#125).
 */
function hostNames(text: string): string[] {
  const plain = text.replace(EMAIL, " ").replace(IP, " ");
  return matches(plain, /\b[a-z][\w-]*(?:\.[\w-]+)+\b/gi).filter((name) => {
    const last = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    return last !== "example" && !FILE_EXTENSIONS.has(last) && !/^\d+$/.test(last);
  });
}

/** The checks every text the pack holds must pass, whole file or unpacked part. */
function checkSynthetic(text: string): void {
  expect(text).toMatch(/^[\x20-\x7e\t\r\n]*$/);
  for (const address of matches(text, EMAIL)) expect(address).toMatch(/\.example$/);
  expect(hostNames(text)).toEqual([]);
  expect(matches(text, /https?:\/\/|\bwww\./gi)).toEqual([]);
  for (const ip of matches(text, IP)) {
    expect(DOCUMENTATION_RANGES.some((range) => ip.startsWith(range))).toBe(true);
  }
  const phones = matches(text, /(?:\+61 ?|\(0|\b0)[2-478]\)?(?: ?\d){8}\b/g);
  expect(phones.filter((n) => !FICTION_NUMBERS.has(n))).toEqual([]);
  const withoutFiction = [...FICTION_NUMBERS].reduce((t, n) => t.replaceAll(n, ""), text);
  expect(matches(withoutFiction, /\b\d(?: ?\d){8,}\b/g)).toEqual([]);
  for (const secret of matches(text, /password:\s*\S+/gi)) expect(secret).toContain("Example");
}

describe.each(PACK_FILES.map((file) => [file.label.path, file] as const))(
  "%s is plainly synthetic",
  (_path, file) => {
    test("carries the synthetic-data banner", () => {
      expect(file.text.includes(BANNER) || file.text.includes(SCAN_BANNER)).toBe(true);
    });

    test("holds only reserved names, documentation addresses and fiction numbers", () => {
      checkSynthetic(file.text);
    });

    test("holds nothing else once unpacked, and each file inside carries the banner", async () => {
      for (const part of await decodedParts(file)) {
        checkSynthetic(part.text.replace(/\r\n/g, "\n"));
        if (part.standalone)
          expect({ where: part.where, banner: part.text.includes(BANNER) }).toEqual({
            where: part.where,
            banner: true,
          });
      }
    });
  },
);

test("the host-name check flags a real-looking domain and lets the pack's own names through", () => {
  expect(hostNames("Mail relay smtp.contoso.net and portal.gov")).toEqual([
    "smtp.contoso.net",
    "portal.gov",
  ]);
  expect(
    hostNames("ops@qss.example, files ws-004.txt, V1.2, 198.51.100.21 and app.qss.example"),
  ).toEqual([]);
});
