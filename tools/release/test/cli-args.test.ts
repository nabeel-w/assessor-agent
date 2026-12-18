import { describe, expect, test } from "bun:test";
import { TARGETS } from "@aa/tools-build/targets";
import { parseCommand, RELEASE_DIR } from "#src/cli-args.ts";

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

  test("--out may come after the targets", () => {
    expect(parseCommand(["build", "--target", "bun-linux-x64", "--out", "dist/e"])).toEqual({
      ok: true,
      command: { name: "build", outDir: "dist/e", targets: ["bun-linux-x64"] },
    });
  });

  test("--out with no folder names the flag, not the targets", () => {
    const parsed = parseCommand(["build", "--target", "bun-linux-x64", "--out"]);
    expect(parsed.ok ? "" : parsed.message).toStartWith("--out needs a folder under dist/\n");
  });

  test("reproduce, sbom, licences, bundle, checksums, compare and version", () => {
    expect(parseCommand(["reproduce", "--target", "bun-darwin-arm64"])).toEqual({
      ok: true,
      command: { name: "reproduce", targets: ["bun-darwin-arm64"] },
    });
    for (const name of ["sbom", "licences", "bundle", "checksums"] as const) {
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
    [["sbom", "--out"]],
    [["bundle", "--out", "/tmp/bundle"]],
    [["build", "--out", "dist/a", "--out", "dist/b"]],
    [["compare", "a"]],
    [["version", "--tag"]],
  ])("rejects %j", (argv) => {
    expect(parseCommand(argv).ok).toBe(false);
  });
});

describe("usage text", () => {
  test("a bad --target prints the release usage, not tools/build's", () => {
    for (const argv of [
      ["build", "--target", "bun-linux-x64", "bun-darwin-arm64"],
      ["reproduce", "--target", "bun-freebsd-x64"],
    ]) {
      const parsed = parseCommand(argv);
      expect(parsed.ok).toBe(false);
      if (parsed.ok) continue;
      expect(parsed.message).toContain("usage: bun tools/release/src/cli.ts");
      expect(parsed.message).not.toContain("tools/build/src/build.ts");
    }
    const unknown = parseCommand(["reproduce", "--target", "bun-freebsd-x64"]);
    expect(unknown.ok ? "" : unknown.message).toStartWith("unknown target: bun-freebsd-x64\n");
  });
});

describe("release pull request commands", () => {
  test("prepare, notes and check-pr", () => {
    expect(parseCommand(["prepare"])).toEqual({ ok: true, command: { name: "prepare" } });
    expect(parseCommand(["notes"])).toEqual({ ok: true, command: { name: "notes" } });
    expect(parseCommand(["check-pr", "--base", "origin/main"])).toEqual({
      ok: true,
      command: { name: "check-pr", base: "origin/main" },
    });
  });

  test.each([
    [["prepare", "minor"]],
    [["notes", "--version", "1.0.0"]],
    [["check-pr"]],
    [["check-pr", "--base"]],
    [["check-pr", "--base", "origin/main", "extra"]],
  ])("refuses %j", (argv) => {
    expect(parseCommand(argv).ok).toBe(false);
  });
});
