import { describe, expect, test } from "bun:test";
import { markdownCell } from "#src/markdown.ts";

describe("markdownCell", () => {
  test.each([
    ["a | b", "a \\| b"],
    ["line\nbreak\r\nthere", "line break there"],
    ["<script>*x*</script>", "\\<script\\>\\*x\\*\\</script\\>"],
    ["`code` [link](x) # h \\ _", "\\`code\\` \\[link\\](x) \\# h \\\\ \\_"],
    ["AT&amp;T &lt;b&gt;", "AT\\&amp;T \\&lt;b\\&gt;"],
    [true, "yes"],
    [42, "42"],
    [undefined, ""],
  ] as const)("a Markdown cell keeps %p in its cell", (cell, text) => {
    expect(markdownCell(cell)).toBe(text);
  });
});
