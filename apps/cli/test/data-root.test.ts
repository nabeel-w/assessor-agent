import { describe, expect, test } from "bun:test";
import { resolveDataRoot } from "#src/data-root.ts";

describe("resolveDataRoot on Linux", () => {
  const base = { platform: "linux", homedir: "/home/alex" } as const;

  test("defaults to ~/.local/share/assessor-agent", () => {
    expect(resolveDataRoot({ ...base, env: {} })).toEqual({
      path: "/home/alex/.local/share/assessor-agent",
      source: "default",
    });
  });

  test("uses an absolute XDG_DATA_HOME", () => {
    expect(resolveDataRoot({ ...base, env: { XDG_DATA_HOME: "/data/xdg" } })).toEqual({
      path: "/data/xdg/assessor-agent",
      source: "XDG_DATA_HOME",
    });
  });

  test("ignores an empty or relative XDG_DATA_HOME", () => {
    for (const value of ["", "  ", "relative/dir"]) {
      expect(resolveDataRoot({ ...base, env: { XDG_DATA_HOME: value } }).source).toBe("default");
    }
  });

  test("treats other Unix platforms like Linux", () => {
    expect(resolveDataRoot({ ...base, platform: "freebsd", env: {} }).path).toBe(
      "/home/alex/.local/share/assessor-agent",
    );
  });
});

describe("resolveDataRoot on macOS", () => {
  test("uses ~/Library/Application Support/Assessor Agent and ignores XDG", () => {
    expect(
      resolveDataRoot({
        platform: "darwin",
        homedir: "/Users/alex",
        env: { XDG_DATA_HOME: "/data/xdg" },
      }),
    ).toEqual({
      path: "/Users/alex/Library/Application Support/Assessor Agent",
      source: "default",
    });
  });
});

describe("resolveDataRoot on Windows", () => {
  const base = { platform: "win32", homedir: "C:\\Users\\alex" } as const;

  test("uses %LOCALAPPDATA%\\Assessor Agent", () => {
    expect(
      resolveDataRoot({ ...base, env: { LOCALAPPDATA: "C:\\Users\\alex\\AppData\\Local" } }),
    ).toEqual({ path: "C:\\Users\\alex\\AppData\\Local\\Assessor Agent", source: "LOCALAPPDATA" });
  });

  test("falls back to the profile's AppData\\Local when LOCALAPPDATA is unset", () => {
    expect(resolveDataRoot({ ...base, env: {} })).toEqual({
      path: "C:\\Users\\alex\\AppData\\Local\\Assessor Agent",
      source: "default",
    });
  });
});

describe("AA_DATA_DIR", () => {
  test("overrides every platform rule", () => {
    const env = { AA_DATA_DIR: "/srv/aa", XDG_DATA_HOME: "/data/xdg", LOCALAPPDATA: "C:\\L" };
    expect(resolveDataRoot({ platform: "linux", homedir: "/home/alex", env })).toEqual({
      path: "/srv/aa",
      source: "AA_DATA_DIR",
    });
    expect(resolveDataRoot({ platform: "darwin", homedir: "/Users/alex", env }).source).toBe(
      "AA_DATA_DIR",
    );
    expect(
      resolveDataRoot({
        platform: "win32",
        homedir: "C:\\Users\\alex",
        env: { AA_DATA_DIR: "D:/aa/" },
      }),
    ).toEqual({ path: "D:\\aa\\", source: "AA_DATA_DIR" });
  });

  test("is ignored when empty", () => {
    expect(
      resolveDataRoot({ platform: "linux", homedir: "/home/alex", env: { AA_DATA_DIR: "" } })
        .source,
    ).toBe("default");
  });
});
