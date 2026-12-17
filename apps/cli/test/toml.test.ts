import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { encodeToml } from "#src/engagement/toml.ts";

describe("encodeToml (engagement.toml writer)", () => {
  test("writes scalars first, then each subtable under a dotted header", () => {
    const text = encodeToml({
      id: "abc",
      formatVersion: 1,
      hosted: false,
      skipped: undefined,
      keys: { passphrase: { salt: "AAAA", opsLimit: 3 }, kind: "wraps" },
    });
    expect(text).toBe(
      [
        'id = "abc"',
        "formatVersion = 1",
        "hosted = false",
        "",
        "[keys]",
        'kind = "wraps"',
        "",
        "[keys.passphrase]",
        'salt = "AAAA"',
        "opsLimit = 3",
        "",
      ].join("\n"),
    );
    expect(Bun.TOML.parse(text)).toEqual({
      id: "abc",
      formatVersion: 1,
      hosted: false,
      keys: { kind: "wraps", passphrase: { salt: "AAAA", opsLimit: 3 } },
    });
  });

  test("any well-formed string survives a round trip through Bun's TOML parser", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }),
        fc.string({ unit: "binary" }).filter((text) => text.isWellFormed()),
        // Control characters, DEL among them, which TOML requires escaped.
        fc.string({
          unit: fc.integer({ min: 0, max: 0xa0 }).map((code) => String.fromCharCode(code)),
        }),
        (a, b, c) => {
          const table = { a, table: { b, c } };
          expect(Bun.TOML.parse(encodeToml(table))).toEqual(table);
        },
      ),
    );
  });

  test("escapes DEL, which JSON leaves raw and TOML refuses raw", () => {
    const text = encodeToml({ x: "a\u007fb" });
    expect(text).toBe('x = "a\\u007Fb"\n');
    expect(Bun.TOML.parse(text)).toEqual({ x: "a\u007fb" });
  });

  test("refuses what the manifest never holds", () => {
    expect(() => encodeToml({ "a key": "x" })).toThrow(TypeError);
    expect(() => encodeToml({ "a.b": "x" })).toThrow(TypeError);
    expect(() => encodeToml({ x: 1.5 })).toThrow(TypeError);
    expect(() => encodeToml({ x: Number.MAX_SAFE_INTEGER + 1 })).toThrow(TypeError);
    expect(() => encodeToml({ x: "\uD800" })).toThrow(TypeError);
  });
});
