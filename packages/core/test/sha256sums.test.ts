import { describe, expect, test } from "bun:test";
import { isPlainRelativePath, parseSums, SUMS_FILE } from "#src/sha256sums.ts";

const hex = (c: string) => c.repeat(64);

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

  test("reads CRLF line endings as LF (#113)", () => {
    expect(parseSums(`${hex("a")}  x/aa\r\n${hex("b")}  x/b\r\n`)).toEqual({
      ok: true,
      digests: [
        { path: "x/aa", sha256: hex("a") },
        { path: "x/b", sha256: hex("b") },
      ],
    });
  });

  test.each([
    [`${hex("a")}  x\ry`, "carriage return inside the path"],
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
});

describe("isPlainRelativePath", () => {
  test.each(["a", "bun-linux-x64/aa", "third-party/@scope/name@1.0.0/LICENSE"])(
    "accepts %j",
    (path) => {
      expect(isPlainRelativePath(path)).toBe(true);
    },
  );

  test.each(["", "/a", "a/../b", "./a", "a//b", "a\\b", "a\nb"])("rejects %j", (path) => {
    expect(isPlainRelativePath(path)).toBe(false);
  });
});

test("the checksums file is SHA256SUMS", () => {
  expect(SUMS_FILE).toBe("SHA256SUMS");
});
