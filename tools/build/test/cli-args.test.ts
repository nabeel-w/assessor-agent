import { describe, expect, test } from "bun:test";
import { parseArgs } from "#src/cli-args.ts";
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
