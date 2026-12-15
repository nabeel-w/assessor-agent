import { describe, expect, test } from "bun:test";
import { EntryName, MediaType, ParsedEntry, ParsedSegment, ParseOutput } from "#src/parse.ts";
import { PARSE_LIMITS } from "#src/parse-limits.ts";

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

  test("ParseOutput is strict", () => {
    expect(ParseOutput.safeParse({ mediaType: "text/plain", segments: [] }).success).toBe(true);
    expect(ParseOutput.safeParse({ mediaType: "text/plain", segments: [], x: 1 }).success).toBe(
      false,
    );
  });

  test("EntryName takes relative paths and refuses traversal, roots, drives and controls", () => {
    for (const ok of ["a.txt", "docs/policy v2.txt", "café/ü.md", "a..b.txt", "...txt"]) {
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
