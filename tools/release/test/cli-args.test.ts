import { describe, expect, test } from "bun:test";
import { TARGETS } from "@aa/tools-build/targets";
import { isReleaseDir, parseCommand, RELEASE_DIR } from "#src/cli-args.ts";

describe("parseCommand", () => {
  test("build defaults to every target in dist/release", () => {
    expect(parseCommand(["build"])).toEqual({
      ok: true,
      command: { name: "build", outDir: RELEASE_DIR, targets: [...TARGETS] },
    });
  });

  test("build takes an output folder and targets", () => {
    expect(parseCommand(["build", "--out", "dist/a", "--target", "bun-linux-x64"])).toEqual({
      ok: true,
      command: { name: "build", outDir: "dist/a", targets: ["bun-linux-x64"] },
    });
  });

  test("reproduce, sbom, licences, checksums, compare and version", () => {
    expect(parseCommand(["reproduce", "--target", "bun-darwin-arm64"])).toEqual({
      ok: true,
      command: { name: "reproduce", targets: ["bun-darwin-arm64"] },
    });
    for (const name of ["sbom", "licences", "checksums"] as const) {
      expect(parseCommand([name, "--out", "dist/x"])).toEqual({
        ok: true,
        command: { name, outDir: "dist/x" },
      });
    }
    expect(parseCommand(["compare", "a", "b"])).toEqual({
      ok: true,
      command: { name: "compare", first: "a", second: "b" },
    });
    expect(parseCommand(["version", "--tag", "v1.0.0"])).toEqual({
      ok: true,
      command: { name: "version", tag: "v1.0.0" },
    });
  });

  test.each([
    [[]],
    [["publish"]],
    [["build", "--out", "/tmp/x"]],
    [["build", "--out", "dist/../src"]],
    [["build", "--target", "bun-freebsd-x64"]],
    [["sbom", "extra"]],
    [["compare", "a"]],
    [["version", "--tag"]],
  ])("rejects %j", (argv) => {
    expect(parseCommand(argv).ok).toBe(false);
  });
});

describe("isReleaseDir", () => {
  test("only folders under dist/", () => {
    expect(isReleaseDir("dist/release")).toBe(true);
    expect(isReleaseDir("dist")).toBe(false);
    expect(isReleaseDir("dist/")).toBe(false);
    expect(isReleaseDir("src/release")).toBe(false);
    expect(isReleaseDir("dist/a/../../x")).toBe(false);
  });
});
