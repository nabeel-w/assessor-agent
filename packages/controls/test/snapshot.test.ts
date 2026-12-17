import { describe, expect, test } from "bun:test";
import { Classification, IsmSnapshotManifest } from "@aa/core";
import { controlsFor, loadSnapshot } from "#src/index.ts";
import { fixtureSource, fixtureTexts, profileIdCount } from "./support.ts";

const load = (version: string) => {
  const result = loadSnapshot(fixtureSource(version), version);
  if (!result.ok) throw new Error(`fixture ${version} failed to load: ${result.error.message}`);
  return result.value;
};

const countsOf = (version: string) =>
  Object.fromEntries(Classification.options.map((c) => [c, controlsFor(load(version), c).length]));

describe("control counts per classification match the snapshot's baselines", () => {
  for (const version of ["2000.01", "2000.06"]) {
    test(`${version}: each count equals the ids its baseline profile lists`, () => {
      const texts = fixtureTexts(version);
      const manifest = IsmSnapshotManifest.parse(
        JSON.parse(texts[`ism/${version}/snapshot.json`] ?? ""),
      );
      for (const classification of Classification.options) {
        const key = `ism/${version}/${manifest.baselines[classification].file}`;
        expect(controlsFor(load(version), classification).length).toBe(profileIdCount(texts, key));
      }
    });
  }

  test("golden counts for the synthetic fixtures", () => {
    expect(countsOf("2000.01")).toEqual({ NC: 3, OS: 4, P: 5, S: 6, TS: 7 });
    expect(countsOf("2000.06")).toEqual({ NC: 4, OS: 5, P: 6, S: 7, TS: 8 });
  });

  test("every control in a baseline names that classification in its applicability", () => {
    const snapshot = load("2000.06");
    for (const classification of Classification.options) {
      for (const control of controlsFor(snapshot, classification)) {
        expect(control.applicability).toContain(classification);
      }
    }
  });
});

describe("loadSnapshot reads the OSCAL catalogue", () => {
  const byId = (id: string) => load("2000.01").controls.find((c) => c.ismId === id);

  test("controls are sorted by id and carry their props", () => {
    const snapshot = load("2000.01");
    expect(snapshot.controls.map((c) => c.ismId)).toEqual([
      "ISM-9001",
      "ISM-9002",
      "ISM-9003",
      "ISM-9004",
      "ISM-9005",
      "ISM-9006",
      "ISM-9007",
      "ISM-9008",
    ]);
    expect(byId("ISM-9007")).toEqual({
      ismId: "ISM-9007",
      revision: 5,
      updated: "Jan-00",
      statement: "Synthetic control: synthetic macros are disabled.",
      guidance: "Synthetic guidance: start from a hardened image.",
      applicability: ["NC", "OS", "P"],
      essentialEight: ["ML1", "ML2", "ML3"],
      family: "Guidelines for Synthetic Hardening",
      topic: "Synthetic configuration",
    });
  });

  test("guidance comes from the control, else the nearest group, else is empty", () => {
    expect(byId("ISM-9004")?.guidance).toBe("Synthetic guidance: rebuild images monthly.");
    expect(byId("ISM-9001")?.guidance).toBe("Synthetic guidance: name one accountable person.");
    expect(byId("ISM-9003")?.guidance).toBe("");
  });

  test("family is the guideline and topic the innermost group, at any depth", () => {
    expect(byId("ISM-9001")).toMatchObject({
      family: "Guidelines for Synthetic Governance",
      topic: "Appointing a synthetic officer",
    });
    expect(byId("ISM-9003")?.topic).toBe("Synthetic incident handling");
  });

  test("a statement with nested items keeps every item", () => {
    expect(byId("ISM-9008")?.statement).toBe(
      "Synthetic control: synthetic logs are kept for:\nseven synthetic years;\ntwo synthetic copies.",
    );
  });
});
