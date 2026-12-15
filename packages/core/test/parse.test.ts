import { describe, expect, test } from "bun:test";
import { MediaType, ParsedSegment, ParseOutput } from "#src/parse.ts";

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
});
