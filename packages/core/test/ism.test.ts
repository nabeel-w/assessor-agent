import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  Classification,
  Control,
  hasIsmPrefix,
  IsmId,
  IsmSnapshotManifest,
  IsmVersion,
  normaliseIsmId,
  ScopeReason,
} from "#src/index.ts";

describe("ISM schemas", () => {
  test("classifications are the five ISM baselines", () => {
    expect(Classification.options).toEqual(["NC", "OS", "P", "S", "TS"]);
  });

  test("IsmVersion accepts ASD's release dates only", () => {
    for (const ok of ["2026.12", "2026.06.18", "1999.01.01", "2026.09.4"]) {
      expect(IsmVersion.safeParse(ok).success).toBe(true);
    }
    for (const bad of [
      "2026",
      "2026.13",
      "2026.12.32",
      "v2026.12",
      "2026.1",
      "../2026.12",
      "2026.09.0",
    ]) {
      expect(IsmVersion.safeParse(bad).success).toBe(false);
    }
  });

  test("IsmId is the upper-case four-digit form", () => {
    expect(IsmId.safeParse("ISM-1507").success).toBe(true);
    for (const bad of ["ism-1507", "1507", "ISM-150", "ISM-15070"]) {
      expect(IsmId.safeParse(bad).success).toBe(false);
    }
  });

  test("normaliseIsmId reads the ways a client writes a control id", () => {
    for (const loose of [
      "ISM-1507",
      "ism-1507",
      "ISM 1507",
      "ISM1507",
      " 1507 ",
      "Ism\u20131507",
    ]) {
      expect(normaliseIsmId(loose)).toBe("ISM-1507");
    }
    expect(normaliseIsmId("41")).toBe("ISM-0041");
    expect(normaliseIsmId("ism-974")).toBe("ISM-0974");
    for (const bad of ["ISM-15070", "15070", "ISM-1507a", "Control 1507", "SSP-001", "1.5", ""]) {
      expect(normaliseIsmId(bad)).toBeUndefined();
    }
  });

  test("any number up to 9999, written any way a client does, reads as itself", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9999 }),
        fc.constantFrom("ISM-", "ism-", "ISM ", "Ism", "ISM\u2013", ""),
        (n, prefix) => {
          const id = `ISM-${String(n).padStart(4, "0")}`;
          expect(normaliseIsmId(`${prefix}${String(n).padStart(4, "0")}`)).toBe(id);
          expect(normaliseIsmId(`${prefix}${n}`)).toBe(id);
        },
      ),
    );
  });

  test("hasIsmPrefix tells an id written with the ISM prefix from a bare number", () => {
    expect(["ISM-1507", "ism 1507", " Ism1507"].map(hasIsmPrefix)).toEqual([true, true, true]);
    expect(["1507", "41", ""].map(hasIsmPrefix)).toEqual([false, false, false]);
  });

  test("a control without applicability or Essential Eight levels is valid", () => {
    const control = {
      ismId: "ISM-9001",
      revision: 0,
      updated: "Jan-00",
      statement: "Synthetic statement.",
      guidance: "",
      applicability: [],
      essentialEight: [],
      family: "Synthetic guideline",
      topic: "Synthetic topic",
    };
    expect(Control.parse(control)).toEqual(control);
    expect(Control.safeParse({ ...control, extra: true }).success).toBe(false);
  });

  test("a snapshot manifest pins every file by SHA-256 and names an https source", () => {
    const pinned = (file: string) => ({ file, sha256: "a".repeat(64) });
    const baselines = Object.fromEntries(
      Classification.options.map((c) => [c, pinned(`${c.toLowerCase()}.json`)]),
    );
    const manifest = {
      version: "2000.01",
      title: "Synthetic",
      source: "https://synthetic.invalid/ism",
      licence: "Synthetic",
      attribution: "Synthetic",
      catalog: pinned("catalog.json"),
      baselines,
    };
    const parses = (value: object) => IsmSnapshotManifest.safeParse(value).success;
    expect(parses(manifest)).toBe(true);
    const { TS: _dropped, ...missingTs } = baselines;
    expect(parses({ ...manifest, baselines: missingTs })).toBe(false);
    for (const file of ["../catalog.json", "sub/catalog.json", "catalog.xml", ".json"]) {
      expect(parses({ ...manifest, catalog: pinned(file) })).toBe(false);
    }
    expect(parses({ ...manifest, catalog: "catalog.json" })).toBe(false);
    expect(parses({ ...manifest, catalog: { file: "catalog.json", sha256: "A".repeat(64) } })).toBe(
      false,
    );
    for (const source of ["http://synthetic.invalid/ism", "synthetic", ""]) {
      expect(parses({ ...manifest, source })).toBe(false);
    }
    const { attribution: _none, ...unattributed } = manifest;
    expect(parses(unattributed)).toBe(false);
  });

  test("a scope reason is one line of the assessor's text", () => {
    expect(ScopeReason.parse("  Synthetic: no wireless in the boundary. ")).toBe(
      "Synthetic: no wireless in the boundary.",
    );
    for (const bad of ["", "   ", "two\nlines", "x".repeat(2001), "bidi \u202e text"]) {
      expect(ScopeReason.safeParse(bad).success).toBe(false);
    }
  });
});
