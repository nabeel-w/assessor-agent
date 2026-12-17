import { describe, expect, test } from "bun:test";
import { jsonText } from "#src/output.ts";

describe("jsonText", () => {
  test("writes bidi controls and line separators as escapes, and parses back the same", () => {
    const value = { path: "scan \u202Egnp.exe", other: "a\u2066b\u2069c\u200Fd\u2028e\u061Cf" };
    const text = jsonText(value);
    expect(text).not.toMatch(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u2028\u2029]/);
    expect(text).toContain('"scan \\u202egnp.exe"');
    expect(JSON.parse(text)).toEqual(value);
    const plain = { name: "Zugriffs\u00FCbersicht \u6587\u4EF6" };
    expect(jsonText(plain)).toBe(JSON.stringify(plain, null, 2));
  });
});
