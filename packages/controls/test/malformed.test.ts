import { describe, expect, test } from "bun:test";
import type { AaErrorCode } from "@aa/core";
import { loadSnapshot } from "#src/index.ts";
import { fixtureTexts, sourceOf } from "./support.ts";

const V = "2000.01";
const CATALOG = `ism/${V}/ISM_catalog.json`;
const PROTECTED = `ism/${V}/ISM_PROTECTED-baseline_profile.json`;
const MANIFEST = `ism/${V}/snapshot.json`;

/** Loads the 2000.01 fixture after replacing one file's text. */
function loadWith(key: string, change: (text: string) => string): AaErrorCode | "ok" {
  const files = fixtureTexts(V);
  files[key] = change(files[key] ?? "");
  const result = loadSnapshot(sourceOf(files), V);
  return result.ok ? "ok" : result.error.code;
}

const without = (key: string): AaErrorCode | "ok" => {
  const files = fixtureTexts(V);
  delete files[key];
  const result = loadSnapshot(sourceOf(files), V);
  return result.ok ? "ok" : result.error.code;
};

describe("loadSnapshot refuses a snapshot it cannot trust", () => {
  test("the unchanged fixture loads", () => {
    expect(loadWith(CATALOG, (text) => text)).toBe("ok");
  });

  test("a baseline that selects a control not applicable to it", () => {
    expect(loadWith(PROTECTED, (t) => t.replace('"ism-9001",', '"ism-9001", "ism-9006",'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("a baseline that leaves out an applicable control", () => {
    expect(loadWith(PROTECTED, (t) => t.replace('"ism-9001",', ""))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a baseline that names a control missing from the catalogue", () => {
    expect(loadWith(PROTECTED, (t) => t.replace('"ism-9001",', '"ism-9001", "ism-9999",'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("a baseline id that is not an ISM id", () => {
    expect(loadWith(PROTECTED, (t) => t.replace('"ism-9001"', '"ac-2"'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("a control listed twice in the catalogue", () => {
    expect(loadWith(CATALOG, (t) => t.replace('"id": "ism-9002"', '"id": "ism-9001"'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("an applicability value that is not a classification", () => {
    expect(loadWith(CATALOG, (t) => t.replace('"value": "TS"', '"value": "SECRETISH"'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("a revision that is not a whole number", () => {
    expect(loadWith(CATALOG, (t) => t.replace('"value": "5"', '"value": ""'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("a control with no statement", () => {
    expect(loadWith(CATALOG, (t) => t.replace('"name": "statement"', '"name": "item"'))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
  });

  test("a catalogue that is not JSON", () => {
    expect(loadWith(CATALOG, (t) => t.slice(0, 100))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a manifest for another release", () => {
    expect(
      loadWith(MANIFEST, (t) => t.replace('"version": "2000.01"', '"version": "2000.06"')),
    ).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a manifest file name that points outside its folder", () => {
    expect(
      loadWith(MANIFEST, (t) => t.replace('"ISM_catalog.json"', '"../ISM_catalog.json"')),
    ).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a baseline file the manifest names but the bundle lacks", () => {
    expect(without(PROTECTED)).toBe("INTERNAL_IO");
  });

  test("a release with no manifest", () => {
    expect(without(MANIFEST)).toBe("INTERNAL_IO");
  });
});

describe("the catalogue is read as ASD writes it", () => {
  test("ASD's cyber security principles are left out of the controls and the baselines", () => {
    const result = loadSnapshot(sourceOf(fixtureTexts(V)), V);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.controls.some((control) => control.ismId.includes("PRINCIPLE"))).toBe(
      false,
    );
    expect(result.value.controls).toHaveLength(8);
  });

  test("a prop outside ASD's namespace is not read: a revision there is no revision", () => {
    const otherNs = (t: string) =>
      t.replace(
        '"name": "revision",\n                        "ns": "https://cyber.gov.au/ns/ism/oscal/3.0"',
        '"name": "revision",\n                        "ns": "https://synthetic.invalid/other"',
      );
    expect(loadWith(CATALOG, otherNs)).toBe("INTERNAL_PARSE_FAILED");
  });
});
