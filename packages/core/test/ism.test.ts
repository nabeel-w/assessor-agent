import { describe, expect, test } from "bun:test";
import {
  Classification,
  Control,
  IsmId,
  IsmSnapshotManifest,
  IsmVersion,
  normaliseIsmId,
} from "#src/index.ts";

describe("ISM schemas", () => {
  test("classifications are the five ISM baselines", () => {
    expect(Classification.options).toEqual(["NC", "OS", "P", "S", "TS"]);
  });

  test("IsmVersion accepts ASD's release dates only", () => {
    for (const ok of ["2026.12", "2026.06.18", "1999.01.01"]) {
      expect(IsmVersion.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["2026", "2026.13", "2026.12.32", "v2026.12", "2026.1", "../2026.12"]) {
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
    for (const bad of ["ISM-150", "15070", "ISM-1507a", "Control 1507", "SSP-001", ""]) {
      expect(normaliseIsmId(bad)).toBeUndefined();
    }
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

  test("a snapshot manifest names a baseline for every classification, by bare file name", () => {
    const baselines = { NC: "nc.json", OS: "os.json", P: "p.json", S: "s.json", TS: "ts.json" };
    const manifest = {
      version: "2000.01",
      title: "Synthetic",
      source: "Synthetic",
      licence: "Synthetic",
      catalog: "catalog.json",
      baselines,
    };
    expect(IsmSnapshotManifest.safeParse(manifest).success).toBe(true);
    const { TS: _dropped, ...missingTs } = baselines;
    expect(IsmSnapshotManifest.safeParse({ ...manifest, baselines: missingTs }).success).toBe(
      false,
    );
    for (const catalog of ["../catalog.json", "sub/catalog.json", "catalog.xml", ".json"]) {
      expect(IsmSnapshotManifest.safeParse({ ...manifest, catalog }).success).toBe(false);
    }
  });
});
