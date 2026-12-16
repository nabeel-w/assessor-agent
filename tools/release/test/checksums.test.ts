import { describe, expect, test } from "bun:test";
import { isSafeRelativePath } from "@aa/tools-build/paths";
import fc from "fast-check";
import {
  compareSums,
  describeDiff,
  type FileDigest,
  formatSums,
  isIdentical,
  parseSums,
} from "#src/checksums.ts";

const hex = (c: string) => c.repeat(64);

describe("formatSums", () => {
  test("writes sha256sum lines sorted by path, by code unit not locale", () => {
    const text = formatSums([
      { path: "b/aa", sha256: hex("2") },
      { path: "B/aa", sha256: hex("1") },
      { path: "a.map", sha256: hex("3") },
    ]);
    expect(text).toBe(`${hex("1")}  B/aa\n${hex("3")}  a.map\n${hex("2")}  b/aa\n`);
  });

  test("is empty for no files", () => {
    expect(formatSums([])).toBe("");
  });
});

describe("parseSums", () => {
  test("reads text and binary mode lines", () => {
    expect(parseSums(`${hex("a")}  x/aa\n${hex("b")} *x/aa.exe\n`)).toEqual({
      ok: true,
      digests: [
        { path: "x/aa", sha256: hex("a") },
        { path: "x/aa.exe", sha256: hex("b") },
      ],
    });
  });

  test.each([
    [`${hex("a")} x`, "one space and no mode"],
    [`${hex("A")}  x`, "upper-case hex"],
    [`${"a".repeat(63)}  x`, "short hash"],
    [`${hex("a")}  /etc/passwd`, "absolute path"],
    [`${hex("a")}  ../x`, "path leaves the folder"],
    [`${hex("a")}  a//b`, "empty path part"],
    [`${hex("a")}  x\n${hex("b")}  x`, "duplicate path"],
    ["\n", "blank line"],
  ])("rejects %j (%s)", (text) => {
    expect(parseSums(text).ok).toBe(false);
  });

  const digest = fc.record({
    path: fc
      .array(fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/), { minLength: 1, maxLength: 3 })
      .map((parts) => parts.join("/"))
      .filter(isSafeRelativePath),
    sha256: fc.stringMatching(/^[0-9a-f]{64}$/),
  });

  test("round-trips anything formatSums writes", () => {
    fc.assert(
      fc.property(fc.uniqueArray(digest, { selector: (d) => d.path }), (digests) => {
        const parsed = parseSums(formatSums(digests));
        expect(parsed.ok).toBe(true);
        if (parsed.ok) expect(isIdentical(compareSums(parsed.digests, digests))).toBe(true);
      }),
    );
  });
});

describe("compareSums", () => {
  const first: FileDigest[] = [
    { path: "same", sha256: hex("1") },
    { path: "changed", sha256: hex("2") },
    { path: "gone", sha256: hex("3") },
  ];
  const second: FileDigest[] = [
    { path: "new", sha256: hex("4") },
    { path: "changed", sha256: hex("5") },
    { path: "same", sha256: hex("1") },
  ];

  test("reports changed, missing and extra files", () => {
    const diff = compareSums(first, second);
    expect(diff).toEqual({ onlyInFirst: ["gone"], onlyInSecond: ["new"], changed: ["changed"] });
    expect(isIdentical(diff)).toBe(false);
    expect(describeDiff(diff)).toEqual([
      "different: changed",
      "only in the first build: gone",
      "only in the second build: new",
    ]);
  });

  test("ignores order", () => {
    expect(isIdentical(compareSums(first, [...first].reverse()))).toBe(true);
  });
});
