import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { evidenceLines } from "#src/review/evidence.ts";
import { highlightedLines, segmentsOf } from "#src/review/highlight.ts";
import { CITED, EVIDENCE_TEXT, itemFor } from "./support.ts";

describe("segmentsOf", () => {
  test("marks the cited ranges, merging overlaps and clamping to the text", () => {
    expect(
      segmentsOf("abcdefgh", [
        { start: 2, end: 4 },
        { start: 3, end: 6 },
        { start: 7, end: 99 },
      ]),
    ).toEqual([
      { text: "ab", cited: false },
      { text: "cdef", cited: true },
      { text: "g", cited: false },
      { text: "h", cited: true },
    ]);
    expect(segmentsOf("abc", [])).toEqual([{ text: "abc", cited: false }]);
    expect(segmentsOf("", [{ start: 0, end: 3 }])).toEqual([{ text: "", cited: false }]);
  });

  test("joined, the segments always give the text back", () => {
    const range = fc.record({
      start: fc.integer({ min: -5, max: 60 }),
      end: fc.integer({ min: -5, max: 60 }),
    });
    fc.assert(
      fc.property(
        fc.string({ maxLength: 50 }),
        fc.array(range, { maxLength: 6 }),
        (text, ranges) => {
          const segments = segmentsOf(text, ranges);
          expect(segments.map((s) => s.text).join("")).toBe(text);
          // Cited characters are exactly those inside some range.
          let at = 0;
          for (const segment of segments) {
            for (let i = 0; i < segment.text.length; i += 1) {
              const inside = ranges.some((r) => at + i >= r.start && at + i < r.end);
              expect(segment.cited).toBe(inside);
            }
            at += segment.text.length;
          }
        },
      ),
    );
  });
});

describe("highlightedLines and evidenceLines", () => {
  test("splits at line breaks and marks a range on each line it crosses", () => {
    expect(highlightedLines("ab\ncd", [{ start: 1, end: 4 }])).toEqual([
      [
        { text: "a", cited: false },
        { text: "b", cited: true },
      ],
      [
        { text: "c", cited: true },
        { text: "d", cited: false },
      ],
    ]);
  });

  test("gives each cited file a heading, then its lines with the quote marked", () => {
    const lines = evidenceLines(itemFor(1));
    expect(lines[0]).toEqual({
      heading: true,
      segments: [{ text: "policies/access.md", cited: false }],
    });
    expect(lines).toHaveLength(1 + EVIDENCE_TEXT.split("\n").length);
    const cited = lines.flatMap((l) => l.segments).filter((s) => s.cited);
    expect(cited.map((s) => s.text)).toEqual([EVIDENCE_TEXT.slice(CITED.start, CITED.end)]);
    expect(evidenceLines(undefined)).toEqual([]);
    expect(evidenceLines(itemFor(2, "none"))).toEqual([]);
  });
});
