import { describe, expect, test } from "bun:test";
import { ParseOutput } from "@aa/core";
import fc from "fast-check";
import { textPlainParser } from "#src/text-plain.ts";

const parse = (text: string | Uint8Array) =>
  textPlainParser.parse(typeof text === "string" ? new TextEncoder().encode(text) : text);

describe("textPlainParser", () => {
  test("returns one segment spanning every line", async () => {
    expect(await parse("one\ntwo\r\nthree")).toEqual({
      ok: true,
      value: {
        mediaType: "text/plain",
        segments: [{ text: "one\ntwo\r\nthree", lineStart: 1, lineEnd: 3 }],
      },
    });
    const trailing = await parse("one\ntwo\n");
    expect(trailing.ok && trailing.value.segments[0]?.lineEnd).toBe(2);
  });

  test("drops a byte-order mark and returns nothing for an empty file", async () => {
    const bom = await parse(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]));
    expect(bom.ok && bom.value.segments[0]?.text).toBe("a");
    expect(await parse("")).toEqual({ ok: true, value: { mediaType: "text/plain", segments: [] } });
  });

  test("refuses bytes that are not UTF-8", async () => {
    const result = await parse(new Uint8Array([0xff, 0xfe, 0x00]));
    expect(result.ok ? undefined : result.error.code).toBe("INTERNAL_PARSE_FAILED");
  });

  test("never throws and always returns schema-valid output", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 256 }), async (bytes) => {
        const result = await parse(bytes);
        if (result.ok) expect(ParseOutput.safeParse(result.value).success).toBe(true);
      }),
    );
  });
});
