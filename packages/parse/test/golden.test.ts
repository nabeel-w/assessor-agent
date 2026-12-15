import { describe, expect, test } from "bun:test";
import { ParseOutput } from "@aa/core";
import { FIXTURES, goldenPath, readFixture } from "./support/fixtures.ts";

describe("golden files", () => {
  for (const { file, parser } of FIXTURES) {
    test(`${file} parses to its golden output`, async () => {
      const result = await parser.parse(await readFixture(file));
      const golden = await Bun.file(goldenPath(file)).json();
      expect(result).toEqual({ ok: true, value: golden });
      expect(ParseOutput.safeParse(golden).success).toBe(true);
    });
  }

  test("the golden files hold page, line and cell positions", async () => {
    const segments = await Promise.all(
      FIXTURES.map(async ({ file }) => (await Bun.file(goldenPath(file)).json()).segments),
    );
    const all = segments.flat();
    expect(all.some((s) => s.page > 1 && s.lineStart >= 1)).toBe(true);
    expect(all.some((s) => s.lineEnd > s.lineStart)).toBe(true);
    expect(all.some((s) => /^[A-Z]+\d+:[A-Z]+\d+$/.test(s.cellRange ?? ""))).toBe(true);
  });
});
