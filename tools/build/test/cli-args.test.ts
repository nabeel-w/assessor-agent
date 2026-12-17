import { describe, expect, test } from "bun:test";
import { OUT_DIR_OPTION, parseArgs, parseBuildArgs } from "#src/cli-args.ts";
import { isBuildOutDir, isDistSubfolder } from "#src/paths.ts";
import { TARGETS } from "#src/targets.ts";

describe("parseArgs", () => {
  test("--all selects every target", () => {
    expect(parseArgs(["--all"])).toEqual({ ok: true, targets: [...TARGETS] });
  });

  test("--host selects this machine", () => {
    expect(parseArgs(["--host"])).toEqual({ ok: true, targets: ["host"] });
    expect(parseArgs(["--host", "--all"]).ok).toBe(false);
  });

  test("--target selects one or more targets without duplicates", () => {
    expect(parseArgs(["--target", "bun-darwin-arm64"])).toEqual({
      ok: true,
      targets: ["bun-darwin-arm64"],
    });
    expect(
      parseArgs([
        "--target",
        "bun-linux-x64",
        "--target",
        "bun-windows-x64",
        "--target",
        "bun-linux-x64",
      ]),
    ).toEqual({ ok: true, targets: ["bun-linux-x64", "bun-windows-x64"] });
  });

  test("rejects empty, unknown and malformed arguments", () => {
    expect(parseArgs([]).ok).toBe(false);
    expect(parseArgs(["--target"]).ok).toBe(false);
    expect(parseArgs(["--target", "bun-plan9-x64"]).ok).toBe(false);
    expect(parseArgs(["--target", "host"]).ok).toBe(false);
    expect(parseArgs(["--all", "--target", "bun-linux-x64"]).ok).toBe(false);
    expect(parseArgs(["bun-linux-x64"]).ok).toBe(false);
  });
});

describe("parseBuildArgs", () => {
  test("builds into dist/ unless a folder under it is given", () => {
    expect(parseBuildArgs(["--host"])).toEqual({ ok: true, outDir: "dist", targets: ["host"] });
    expect(
      parseBuildArgs([OUT_DIR_OPTION, "dist/reproduce/a", "--target", "bun-linux-x64"]),
    ).toEqual({ ok: true, outDir: "dist/reproduce/a", targets: ["bun-linux-x64"] });
    expect(parseBuildArgs([OUT_DIR_OPTION, "dist", "--all"])).toMatchObject({ outDir: "dist" });
  });

  test("refuses an output folder outside dist/, and a missing one", () => {
    for (const dir of ["/tmp/aa", "src", "dist/../src", "dist/", "dist/a/../../x", "../dist/x"]) {
      const parsed = parseBuildArgs([OUT_DIR_OPTION, dir, "--host"]);
      expect(parsed.ok ? "" : parsed.message).toStartWith(`not dist/ or a folder under it: ${dir}`);
    }
    expect(parseBuildArgs([OUT_DIR_OPTION]).ok).toBe(false);
    expect(parseBuildArgs([OUT_DIR_OPTION, "dist/x"]).ok).toBe(false);
  });
});

describe("output folders", () => {
  test("only dist/ and folders under it", () => {
    expect(isDistSubfolder("dist/release")).toBe(true);
    expect(isDistSubfolder("dist")).toBe(false);
    expect(isDistSubfolder("dist/")).toBe(false);
    expect(isDistSubfolder("src/release")).toBe(false);
    expect(isDistSubfolder("dist/a/../../x")).toBe(false);
    expect(isDistSubfolder("dist\\..\\x")).toBe(false);
    expect(isBuildOutDir("dist")).toBe(true);
    expect(isBuildOutDir("distx")).toBe(false);
  });
});
