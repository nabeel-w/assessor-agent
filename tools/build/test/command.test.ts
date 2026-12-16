import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { OUT_DIR_OPTION } from "#src/cli-args.ts";
import {
  buildConfig,
  compiledPathDefines,
  ENTRY,
  OCR_WORKER_ENTRY,
  outfile,
} from "#src/command.ts";
import { CORE_BUILDS, coreBuildFor, inlineTesseractWasm, stubReactDevtools } from "#src/plugins.ts";
import { buildScriptArgs } from "#src/run.ts";
import { binaryName, isTarget, TARGETS } from "#src/targets.ts";

const ROOT = join(import.meta.dir, "..", "..", "..");

describe("buildConfig", () => {
  test("keeps the BUILD-SPEC build flags", () => {
    const config = buildConfig("bun-linux-x64", ROOT);
    expect(config.compile).toEqual({
      target: "bun-linux-x64",
      outfile: join(ROOT, "dist/bun-linux-x64/aa"),
      autoloadDotenv: false,
      autoloadBunfig: false,
    });
    expect(config.minify).toBe(true);
    expect(config.sourcemap).toBe("linked");
    expect(config.bytecode).toBe(true);
    expect(config.format).toBe("esm");
    expect(config.plugins).toEqual([stubReactDevtools, inlineTesseractWasm]);
  });

  test("compiles the CLI and the OCR worker, named after their sources", () => {
    const config = buildConfig("bun-darwin-arm64", ROOT);
    expect(config.entrypoints).toEqual([join(ROOT, ENTRY), join(ROOT, OCR_WORKER_ENTRY)]);
    expect(config.naming).toEqual({ entry: "[name].[ext]" });
    for (const entry of config.entrypoints) expect(existsSync(entry)).toBe(true);
    expect(basename(OCR_WORKER_ENTRY)).toBe("ocr-worker.ts");
  });

  test("puts every target in its own dist folder", () => {
    for (const target of TARGETS) {
      expect(outfile(target)).toBe(`dist/${target}/${binaryName(target)}`);
      const compile = buildConfig(target, ROOT).compile;
      expect(compile).toMatchObject({ target, outfile: join(ROOT, outfile(target)) });
    }
  });

  test("builds into another output folder when one is given", () => {
    expect(outfile("bun-windows-arm64", "dist/release")).toBe(
      "dist/release/bun-windows-arm64/aa.exe",
    );
    expect(buildConfig("bun-linux-x64", ROOT, "dist/release").compile).toMatchObject({
      outfile: join(ROOT, "dist/release/bun-linux-x64/aa"),
    });
  });

  test("records module paths relative to the repo root", () => {
    expect(buildConfig("bun-linux-x64", ROOT).root).toBe(ROOT);
  });

  test("compiles no build-machine path for the module-location globals", () => {
    const unix = compiledPathDefines("bun-linux-arm64");
    expect(unix).toEqual(buildConfig("bun-linux-arm64", ROOT).define ?? {});
    expect(unix["import.meta.url"]).toBe(JSON.stringify("file:///$bunfs/root/aa"));
    expect(unix.__filename).toBe(JSON.stringify("/$bunfs/root/aa"));
    expect(compiledPathDefines("bun-windows-x64")["import.meta.dir"]).toBe(
      JSON.stringify("B:\\~BUN\\root"),
    );
    for (const target of [...TARGETS, "host" as const]) {
      const defines = compiledPathDefines(target);
      for (const key of ["import.meta.dir", "import.meta.url", "import.meta.path", "__dirname"]) {
        expect(defines[key]).toBeDefined();
      }
      for (const value of Object.values(defines)) expect(value).not.toContain(ROOT);
    }
  });

  test("the release tool's child build runs build.ts with the folder and target", () => {
    const args = buildScriptArgs("bun-linux-arm64", "dist/reproduce/a");
    expect(basename(args[0] ?? "")).toBe("build.ts");
    expect(args.slice(1)).toEqual([
      OUT_DIR_OPTION,
      "dist/reproduce/a",
      "--target",
      "bun-linux-arm64",
    ]);
    expect(buildScriptArgs("host", "dist").slice(1)).toEqual([OUT_DIR_OPTION, "dist", "--host"]);
  });

  test("host builds for this machine into dist/host", () => {
    const compile = buildConfig("host", ROOT).compile;
    expect(compile).not.toHaveProperty("target");
    expect(compile).toMatchObject({ outfile: join(ROOT, "dist", "host", binaryName("host")) });
  });
});

describe("inlineTesseractWasm", () => {
  test("maps every tesseract core build to one of the two inlined builds", () => {
    const expected = {
      "tesseract.js-core/tesseract-core-relaxedsimd-lstm": CORE_BUILDS.simd,
      "tesseract.js-core/tesseract-core-relaxedsimd": CORE_BUILDS.simd,
      "tesseract.js-core/tesseract-core-simd-lstm": CORE_BUILDS.simd,
      "tesseract.js-core/tesseract-core-simd": CORE_BUILDS.simd,
      "tesseract.js-core/tesseract-core-lstm": CORE_BUILDS.plain,
      "tesseract.js-core/tesseract-core": CORE_BUILDS.plain,
    };
    for (const [specifier, build] of Object.entries(expected)) {
      expect(coreBuildFor(specifier)).toBe(build);
    }
  });
});

describe("targets", () => {
  test("covers the six first-class targets and two musl variants", () => {
    expect(TARGETS).toHaveLength(8);
    expect(new Set(TARGETS).size).toBe(8);
    expect(TARGETS.filter((t) => t.endsWith("-musl"))).toEqual([
      "bun-linux-x64-musl",
      "bun-linux-arm64-musl",
    ]);
  });

  test("rejects unknown targets", () => {
    expect(isTarget("bun-linux-x64")).toBe(true);
    expect(isTarget("bun-freebsd-x64")).toBe(false);
    expect(isTarget("host")).toBe(false);
  });

  test("names Windows binaries with .exe", () => {
    expect(binaryName("bun-windows-arm64")).toBe("aa.exe");
    expect(binaryName("bun-darwin-arm64")).toBe("aa");
    expect(binaryName("bun-windows-x64", "spike")).toBe("spike.exe");
    expect(binaryName("bun-linux-x64", "spike")).toBe("spike");
  });
});
