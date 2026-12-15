import { describe, expect, test } from "bun:test";
import { ParseOutput } from "@aa/core";
import { GOLDEN, goldenPath, readFixture } from "./support/fixtures.ts";
import { leafFor, parseBytes } from "./support/parse.ts";

describe("golden files", () => {
  for (const { file, mediaType } of GOLDEN) {
    test(`${file} parses to its golden output, through the registered parsers and its leaf`, async () => {
      const bytes = await readFixture(file);
      const golden = await Bun.file(goldenPath(file)).json();
      expect(await parseBytes(bytes, mediaType)).toEqual({ ok: true, value: golden });
      expect(await leafFor(mediaType).parse(bytes)).toEqual({ ok: true, value: golden });
      expect(ParseOutput.safeParse(golden).success).toBe(true);
    });
  }

  test("the golden files hold page, line and cell positions", async () => {
    const segments = await Promise.all(
      GOLDEN.map(async ({ file }) => (await Bun.file(goldenPath(file)).json()).segments),
    );
    const all = segments.flat();
    expect(all.some((s) => s.page > 1 && s.lineStart >= 1)).toBe(true);
    expect(all.some((s) => s.lineEnd > s.lineStart)).toBe(true);
    expect(all.some((s) => /^[A-Z]+\d+:[A-Z]+\d+$/.test(s.cellRange ?? ""))).toBe(true);
  });
});
