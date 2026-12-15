import { describe, expect, test } from "bun:test";
import { parseArgs, USAGE } from "#src/cli-args.ts";

const KNOWN = ["bun-secrets", "sqlite-fts5"];

describe("parseArgs", () => {
  test("mode, output file and repeated --only", () => {
    expect(
      parseArgs(
        ["--mode", "compiled", "--out", "r.json", "--only", "bun-secrets", "--only", "sqlite-fts5"],
        KNOWN,
      ),
    ).toEqual({ ok: true, args: { mode: "compiled", out: "r.json", only: KNOWN } });
  });

  test("mode is required", () => {
    expect(parseArgs(["--out", "r.json"], KNOWN)).toEqual({ ok: false, message: USAGE });
  });

  test("rejects an unknown item, an unknown flag and a missing value", () => {
    expect(parseArgs(["--mode", "bun", "--only", "nope"], KNOWN).ok).toBe(false);
    expect(parseArgs(["--mode", "bun", "--fast", "1"], KNOWN).ok).toBe(false);
    expect(parseArgs(["--mode"], KNOWN).ok).toBe(false);
  });
});
