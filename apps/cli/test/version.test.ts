import { describe, expect, test } from "bun:test";
import { buildProgram } from "../src/program.ts";
import { VERSION } from "../src/version.ts";

describe("aa --version", () => {
  test("prints the root package version", async () => {
    const out: string[] = [];
    const program = buildProgram()
      .exitOverride()
      .configureOutput({ writeOut: (s) => out.push(s) });
    await expect(program.parseAsync(["node", "aa", "--version"])).rejects.toThrow();
    expect(out.join("").trim()).toBe(VERSION);
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
