import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { listControls, loadSnapshot } from "#src/index.ts";
import { fixtureTexts, memoryAssets } from "./support.ts";

const V = "2000.01";
const TEXTS = fixtureTexts(V);
const KEYS = Object.keys(TEXTS);

/** Loads the fixture with `files` replacing some of its texts; fails the test if anything throws. */
function loadsWithoutThrowing(files: Readonly<Record<string, string>>): boolean {
  const assets = memoryAssets({ ...TEXTS, ...files });
  const loaded = loadSnapshot(assets, V);
  const listed = listControls(assets, { classification: "P" });
  return typeof loaded.ok === "boolean" && typeof listed.ok === "boolean";
}

/** A fixture file with a run of characters replaced, inserted or removed. */
const edited = fc
  .record({
    key: fc.constantFrom(...KEYS),
    at: fc.nat(),
    remove: fc.nat(40),
    insert: fc.string({ maxLength: 40 }),
  })
  .map(({ key, at, remove, insert }) => {
    const text = TEXTS[key] ?? "";
    const start = at % (text.length + 1);
    return { [key]: text.slice(0, start) + insert + text.slice(start + remove) };
  });

describe("loadSnapshot never throws (fast-check)", () => {
  test("any JSON value in place of any snapshot file gives a Result", () => {
    const anyFile = fc
      .record({ key: fc.constantFrom(...KEYS), value: fc.jsonValue() })
      .map(({ key, value }) => ({ [key]: JSON.stringify(value) }));
    fc.assert(fc.property(anyFile, loadsWithoutThrowing), { numRuns: 500 });
  });

  test("any text, valid JSON or not, in place of any snapshot file gives a Result", () => {
    const anyText = fc
      .record({ key: fc.constantFrom(...KEYS), text: fc.string({ unit: "binary" }) })
      .map(({ key, text }) => ({ [key]: text }));
    fc.assert(fc.property(anyText, loadsWithoutThrowing), { numRuns: 300 });
  });

  test("random edits to the real fixture texts give a Result", () => {
    fc.assert(fc.property(edited, loadsWithoutThrowing), { numRuns: 1000 });
  });

  test("an OSCAL-shaped document with arbitrary fields gives a Result", () => {
    const catalog = fc
      .record({ groups: fc.array(fc.dictionary(fc.string(), fc.jsonValue()), { maxLength: 4 }) })
      .map((value) => ({ [`ism/${V}/ISM_catalog.json`]: JSON.stringify({ catalog: value }) }));
    fc.assert(fc.property(catalog, loadsWithoutThrowing), { numRuns: 300 });
  });

  test("the unchanged fixture still loads", () => {
    expect(loadSnapshot(memoryAssets(TEXTS), V).ok).toBe(true);
  });
});
