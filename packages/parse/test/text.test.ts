import { describe, expect, test } from "bun:test";
import { csvParser } from "#src/csv.ts";
import { splitLines, wholeTextSegments } from "#src/lines.ts";
import { markdownParser } from "#src/markdown.ts";
import { blockSegments } from "#src/text/blocks.ts";
import { decodeText } from "#src/text/decode.ts";
import { textPlainParser } from "#src/text-plain.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const segmentsOf = async (parser: typeof textPlainParser, text: string) => {
  const result = await parser.parse(bytes(text));
  return result.ok ? result.value.segments : result.error.code;
};

describe("decodeText", () => {
  test("drops a UTF-8 byte-order mark and honours UTF-16 marks", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toEqual({ ok: true, value: "a" });
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toEqual({ ok: true, value: "a" });
    expect(decodeText(new Uint8Array([0xfe, 0xff, 0x00, 0x61]))).toEqual({ ok: true, value: "a" });
  });

  test("refuses bytes that are not valid in the encoding", () => {
    const result = decodeText(new Uint8Array([0x61, 0xc3, 0x28]));
    expect(result.ok ? undefined : result.error.code).toBe("INTERNAL_PARSE_FAILED");
  });
});

describe("lines and blocks", () => {
  test("splits at every kind of line break; a final break adds no line", () => {
    expect(splitLines("a\r\nb\rc\nd\n")).toEqual(["a", "b", "c", "d"]);
    expect(splitLines("")).toEqual([]);
    expect(splitLines("\n")).toEqual([""]);
  });

  test("whole text is one segment over all its lines, and empty text none", () => {
    expect(wholeTextSegments("a\r\nb\n")).toEqual([{ text: "a\r\nb\n", lineStart: 1, lineEnd: 2 }]);
    expect(wholeTextSegments("a\rb\rc")).toEqual([{ text: "a\rb\rc", lineStart: 1, lineEnd: 3 }]);
    expect(wholeTextSegments("")).toEqual([]);
  });

  test("blocks are runs of non-blank lines with their line ranges", () => {
    expect(blockSegments(["a", "b", " ", "", "c"], {}, 10)).toEqual([
      { text: "a\nb", lineStart: 10, lineEnd: 11 },
      { text: "c", lineStart: 14, lineEnd: 14 },
    ]);
    expect(blockSegments(["", "\t"])).toEqual([]);
  });
});

describe("text and Markdown parsers", () => {
  test("an empty text file has no segments", async () => {
    expect(await segmentsOf(textPlainParser, "")).toEqual([]);
  });

  test("a Markdown heading interrupts a paragraph and stands alone", async () => {
    expect(await segmentsOf(markdownParser, "intro\n## Scope\nbody")).toEqual([
      { text: "intro", lineStart: 1, lineEnd: 1 },
      { text: "## Scope", lineStart: 2, lineEnd: 2 },
      { text: "body", lineStart: 3, lineEnd: 3 },
    ]);
    expect(await segmentsOf(markdownParser, "#hashtag")).toEqual([
      { text: "#hashtag", lineStart: 1, lineEnd: 1 },
    ]);
  });

  test("a code fence keeps blank lines and headings, closes only on a long enough run", async () => {
    const source = "````\n# not a heading\n\n```\n````\nafter";
    expect(await segmentsOf(markdownParser, source)).toEqual([
      { text: "````\n# not a heading\n\n```\n````", lineStart: 1, lineEnd: 5 },
      { text: "after", lineStart: 6, lineEnd: 6 },
    ]);
  });

  test("an unclosed fence runs to the end of the file", async () => {
    expect(await segmentsOf(markdownParser, "~~~\na\n\nb")).toEqual([
      { text: "~~~\na\n\nb", lineStart: 1, lineEnd: 4 },
    ]);
  });

  test("text that is not Unicode fails with a parse error", async () => {
    for (const parser of [textPlainParser, markdownParser, csvParser]) {
      const result = await parser.parse(new Uint8Array([0xff, 0x00, 0xfe]));
      expect(result.ok ? undefined : result.error.code).toBe("INTERNAL_PARSE_FAILED");
    }
  });
});
