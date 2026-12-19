import { describe, expect, test } from "bun:test";
import {
  EntryName,
  entryPlaceholder,
  isEntryPlaceholder,
  MediaType,
  ParsedEntry,
  ParsedSegment,
  ParseOutput,
  quotedName,
  shownEntryPart,
} from "#src/parse.ts";
import { PARSE_LIMITS } from "#src/parse-limits.ts";
import { evidenceLocationText } from "#src/schemas/search.ts";

describe("parse schemas", () => {
  test("MediaType takes lowercase types without parameters only", () => {
    for (const ok of ["text/plain", "application/vnd.ms-excel", "image/svg+xml"]) {
      expect(MediaType.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["Text/Plain", "text/plain; charset=utf-8", "text", "/plain", "a/b c"]) {
      expect(MediaType.safeParse(bad).success).toBe(false);
    }
  });

  test("segments keep positions in order and reject unknown keys", () => {
    expect(ParsedSegment.safeParse({ text: "a", lineStart: 2, lineEnd: 3 }).success).toBe(true);
    expect(ParsedSegment.safeParse({ text: "a", lineStart: 3, lineEnd: 2 }).success).toBe(false);
    expect(ParsedSegment.safeParse({ text: "a", page: 0 }).success).toBe(false);
    expect(ParsedSegment.safeParse({ text: "a", cellRange: "A1:C10" }).success).toBe(true);
    expect(ParsedSegment.safeParse({ text: "a", cellRange: "Sheet1!A1" }).success).toBe(false);
    expect(ParsedSegment.safeParse({ text: "a", path: "/x" }).success).toBe(false);
  });

  test("only OCR segments carry a confidence, from 0 to 100", () => {
    const ocr = { text: "a", lineStart: 1, lineEnd: 1 };
    expect(ParsedSegment.safeParse({ ...ocr, confidence: 87 }).success).toBe(true);
    expect(ParsedSegment.safeParse({ ...ocr, confidence: 0 }).success).toBe(true);
    for (const confidence of [-1, 101, "87"]) {
      expect(ParsedSegment.safeParse({ ...ocr, confidence }).success).toBe(false);
    }
  });

  test("an image not read for want of the OCR pack is marked needs_ocr, nothing else", () => {
    const image = { mediaType: "image/png", segments: [] };
    expect(ParseOutput.safeParse({ ...image, status: "needs_ocr" }).success).toBe(true);
    expect(ParseOutput.safeParse({ ...image, status: "parsed" }).success).toBe(false);
    const entry = { path: ["scan.png"], mediaType: "image/png", segments: [] };
    expect(ParsedEntry.safeParse({ ...entry, status: "needs_ocr" }).success).toBe(true);
  });

  test("ParseOutput is strict", () => {
    expect(ParseOutput.safeParse({ mediaType: "text/plain", segments: [] }).success).toBe(true);
    expect(ParseOutput.safeParse({ mediaType: "text/plain", segments: [], x: 1 }).success).toBe(
      false,
    );
  });

  test("EntryName takes relative paths with any spacing; refuses traversal, roots, drives, controls and blanks", () => {
    const fine = [
      "a.txt",
      "docs/policy v2.txt",
      "café/ü.md",
      "a..b.txt",
      "...txt",
      "a\u00a0b",
      "Security  Policy.docx",
      "folder /a.txt",
      " a",
      "a\u00a0\u00a0b.pdf",
      "報告書  最終.docx",
    ];
    for (const ok of fine) {
      expect(EntryName.safeParse(ok).success).toBe(true);
    }
    const bad = [
      "",
      "..",
      "../a",
      "a/../b",
      "a/..",
      "/a",
      "./a",
      "a//b",
      "a/",
      "C:/a",
      "c:a",
      "a\\b",
      "a\u0000b",
      "a\u007fb",
      "invoice\u202efdp.exe",
      "a\u0085b",
      "a\u009bb",
      "a\u2066b\u2069",
      "a\u200bb",
      "a\u200db",
      "\ufeffa",
      "a\u2028b",
      "a\u2029b",
      "a\ud800b",
      "\uff0e\uff0e/a",
      "a\uff0f..\uff0fb",
      "x".repeat(1025),
      "a\ue000b", // private use
      "a\u0378b", // unassigned
      "a\uffffb", // a noncharacter, unassigned
      "a\u3164b", // Hangul filler
      "a\u115fb",
      "a\uffa0b",
      "a\u2800b", // Braille blank
      "...",
      ".. /a",
      "a/. .",
      " ",
      "a/\u3000\u3000",
      "\uff0e\u00a0\uff0e/a",
    ];
    for (const name of bad) expect(EntryName.safeParse(name).success).toBe(false);
  });

  test("ParsedEntry paths are one to maxNestingDepth safe names", () => {
    const entry = {
      path: ["a.zip", "b.txt"],
      status: "parsed",
      mediaType: "text/plain",
      segments: [],
    };
    expect(ParsedEntry.safeParse(entry).success).toBe(true);
    expect(ParsedEntry.safeParse({ ...entry, path: [] }).success).toBe(false);
    expect(ParsedEntry.safeParse({ ...entry, path: ["../b"] }).success).toBe(false);
    const tooDeep = Array.from({ length: PARSE_LIMITS.maxNestingDepth + 1 }, () => "a.zip");
    expect(ParsedEntry.safeParse({ ...entry, path: tooDeep }).success).toBe(false);
    expect(ParsedEntry.safeParse({ ...entry, status: "skipped" }).success).toBe(false);
    const withheld = { ...entry, path: ["a.zip", "entry-2"], nameWithheld: true };
    expect(ParsedEntry.safeParse(withheld).success).toBe(true);
    expect(ParsedEntry.safeParse({ ...withheld, nameWithheld: false }).success).toBe(false);
    const refused = { ...entry, status: "refused" };
    expect(ParsedEntry.safeParse(refused).success).toBe(true);
    expect(ParsedEntry.safeParse({ ...refused, sizeBytes: 1 }).success).toBe(false);
    expect(ParsedEntry.safeParse({ ...refused, segments: [{ text: "a" }] }).success).toBe(false);
    expect(
      ParseOutput.safeParse({ mediaType: "application/zip", segments: [], entries: [entry] })
        .success,
    ).toBe(true);
  });
});

describe("quotedName", () => {
  test("quotes a name and escapes what would hide or break it", () => {
    expect(quotedName("evidence/policy v2.docx")).toBe('"evidence/policy v2.docx"');
    expect(quotedName("invoice‮fdp.exe")).toBe('"invoice\\u{202e}fdp.exe"');
    expect(quotedName("a\nb\tc\u0000")).toBe('"a\\u{a}b\\u{9}c\\u{0}"');
    expect(quotedName(' "x\\y"  z ')).toBe(
      '"\\u{20}\\u{22}x\\u{5c}y\\u{22}\\u{20}\\u{20}z\\u{20}"',
    );
    expect(quotedName("Zugriffsübersicht 文件.pdf")).toBe('"Zugriffsübersicht 文件.pdf"');
  });

  test("escapes every space but U+0020, and combining marks (Mn, Mc, Me) stacked past three", () => {
    expect(quotedName("a\u00A0b\u2000c\u200Ad\u3000e\u202Ff")).toBe(
      '"a\\u{a0}b\\u{2000}c\\u{200a}d\\u{3000}e\\u{202f}f"',
    );
    expect(quotedName("e\u0301\u0302\u0303\u0304\u0305.txt")).toBe(
      '"e\u0301\u0302\u0303\\u{304}\\u{305}.txt"',
    );
    // Enclosing (Me) and spacing (Mc) marks stack too, alone or mixed with the others.
    expect(quotedName("a\u20DD\u20DD\u20DD\u20DD")).toBe('"a\u20DD\u20DD\u20DD\\u{20dd}"');
    expect(quotedName("a\u0903\u0903\u0903\u0903")).toBe('"a\u0903\u0903\u0903\\u{903}"');
    expect(quotedName("a\u0301\u20DD\u0903\u0302")).toBe('"a\u0301\u20DD\u0903\\u{302}"');
    // Up to three marks in a row are text, as in decomposed Vietnamese or pointed Hebrew.
    expect(quotedName("e\u0323\u0302.txt")).toBe('"e\u0323\u0302.txt"');
  });
});

describe("entry names as shown to a person (issue #98)", () => {
  test("a run of spaces that pushes a second extension out of view is shown", () => {
    const name = `invoice.pdf${" ".repeat(60)}.exe`;
    expect(EntryName.safeParse(name).success).toBe(true);
    const shown = quotedName(name);
    expect(shown).not.toContain("  ");
    expect(shown).toBe(`"invoice.pdf${"\\u{20}".repeat(60)}.exe"`);
  });

  test("marks that draw nothing are escaped, though the name rules accept them", () => {
    const marks = [0x34f, 0x17b4, 0x17b5, 0x180b, 0x180c, 0x180d, 0x180f, 0xfe00, 0xfe0f, 0xe0100];
    for (const code of marks) {
      const name = `report${String.fromCodePoint(code)}.pdf`;
      expect(EntryName.safeParse(name).success).toBe(true);
      expect(quotedName(name)).toBe(`"report\\u{${code.toString(16)}}.pdf"`);
    }
  });

  test("a withheld name's placeholder is shown in words, never as a quoted name", () => {
    expect(entryPlaceholder(2)).toBe("entry-2");
    expect(isEntryPlaceholder("entry-2")).toBe(true);
    for (const real of ["entry-02", "entry-0", "entry-2.txt", "dir/entry-2", "Entry-2"]) {
      expect(isEntryPlaceholder(real)).toBe(false);
    }
    expect(shownEntryPart("entry-2")).toBe("[name withheld: entry-2]");
    expect(shownEntryPart("entry-2.txt")).toBe('"entry-2.txt"');
    const where = { path: "mail.zip", entryPath: ["a.zip", "entry-2"], page: 1 };
    expect(evidenceLocationText(where)).toBe(
      '"mail.zip", > "a.zip" > [name withheld: entry-2], page 1',
    );
  });
});
