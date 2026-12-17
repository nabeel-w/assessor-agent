import { describe, expect, test } from "bun:test";
import { detailTable, statusMatrix } from "#src/report.ts";
import type { SpikeResult } from "#src/result.ts";

const result = (overrides: Partial<SpikeResult>): SpikeResult => ({
  item: "sqlite-fts5",
  platform: "darwin",
  arch: "arm64",
  mode: "bun",
  status: "pass",
  detail: "SQLite 3.43.2",
  durationMs: 5,
  ...overrides,
});

describe("statusMatrix", () => {
  test("one row per item, one column per platform, every mode in its cell", () => {
    const table = statusMatrix([
      result({}),
      result({ mode: "compiled", status: "fail" }),
      result({ platform: "win32", arch: "x64" }),
    ]).split("\n");
    expect(table[0]).toBe(
      "| Item | linux-x64 | linux-arm64 | darwin-x64 | darwin-arm64 | win32-x64 | win32-arm64 |",
    );
    expect(table[2]).toBe(
      "| sqlite-fts5 | not run | not run | not run | bun: pass<br>compiled: fail | bun: pass | not run |",
    );
  });
});

describe("detailTable", () => {
  test("escapes pipes so a detail cannot break the table", () => {
    const rows = detailTable([result({ detail: "a | b" })]).split("\n");
    expect(rows[2]).toBe("| sqlite-fts5 | darwin-arm64 | bun | pass | 5 | a \\| b |");
  });
});
