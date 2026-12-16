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
        (a, b) => {
          expect(Bun.TOML.parse(encodeToml({ a, table: { b } }))).toEqual({ a, table: { b } });
        },
      ),
    );
  });

  test("refuses what the manifest never holds", () => {
    expect(() => encodeToml({ "a key": "x" })).toThrow(TypeError);
    expect(() => encodeToml({ "a.b": "x" })).toThrow(TypeError);
    expect(() => encodeToml({ x: 1.5 })).toThrow(TypeError);
    expect(() => encodeToml({ x: Number.MAX_SAFE_INTEGER + 1 })).toThrow(TypeError);
    expect(() => encodeToml({ x: "\uD800" })).toThrow(TypeError);
  });
});
