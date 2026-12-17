import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createAssetReader } from "#src/index.ts";

const SAMPLE = join(import.meta.dir, "fixtures", "sample.txt");

describe("createAssetReader", () => {
  const assets = createAssetReader({
    "ism/2000.06/b.json": SAMPLE,
    "ism/2000.01/a.json": SAMPLE,
    "templates/report.md": SAMPLE,
  });

  test("lists the keys under a prefix, sorted", () => {
    expect(assets.list("ism/")).toEqual(["ism/2000.01/a.json", "ism/2000.06/b.json"]);
    expect(assets.list("ocr/")).toEqual([]);
  });

  test("reads an asset's text", () => {
    expect(assets.read("templates/report.md")).toEqual({
      ok: true,
      value: "synthetic asset text\n",
    });
  });

  test("reads an asset's bytes", () => {
    expect(assets.readBytes("templates/report.md")).toEqual({
      ok: true,
      value: new TextEncoder().encode("synthetic asset text\n"),
    });
  });

  test("a key that is not in the table is never read from disk", () => {
    for (const key of ["ism/missing.json", "constructor", "__proto__", SAMPLE]) {
      for (const result of [assets.read(key), assets.readBytes(key)]) {
        expect(result.ok ? undefined : result.error.code).toBe("INTERNAL_IO");
      }
    }
  });

  test("a listed file that cannot be read is an internal error", () => {
    const broken = createAssetReader({ "ism/x.json": join(import.meta.dir, "fixtures", "none") });
    const result = broken.read("ism/x.json");
    expect(result.ok ? undefined : result.error.code).toBe("INTERNAL_IO");
  });
});
