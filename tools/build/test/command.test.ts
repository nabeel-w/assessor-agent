import { describe, expect, test } from "bun:test";
import { buildArgs, ENTRY } from "#src/command.ts";
import { binaryName, isTarget, TARGETS } from "#src/targets.ts";

describe("buildArgs", () => {
  test("matches the BUILD-SPEC build command exactly", () => {
    expect(["bun", ...buildArgs("bun-linux-x64")].join(" ")).toBe(
      "bun build apps/cli/src/main.ts --compile --target=bun-linux-x64 --minify --sourcemap=linked" +
        " --bytecode --no-compile-autoload-dotenv --no-compile-autoload-bunfig" +
        " --outfile dist/bun-linux-x64/aa",
    );
  });

  test("puts every target in its own dist folder", () => {
    for (const target of TARGETS) {
      const args = buildArgs(target);
      expect(args).toContain(`--target=${target}`);
      expect(args.at(-1)).toBe(`dist/${target}/aa`);
      expect(args[1]).toBe(ENTRY);
    }
  });

  test("builds into another output folder when one is given", () => {
    expect(buildArgs("bun-windows-arm64", "dist/release").at(-1)).toBe(
      "dist/release/bun-windows-arm64/aa",
    );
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
  });

  test("names Windows binaries with .exe", () => {
    expect(binaryName("bun-windows-arm64")).toBe("aa.exe");
    expect(binaryName("bun-darwin-arm64")).toBe("aa");
    expect(binaryName("bun-windows-x64", "spike")).toBe("spike.exe");
    expect(binaryName("bun-linux-x64", "spike")).toBe("spike");
  });
});
