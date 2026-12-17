import { describe, expect, test } from "bun:test";
import { ScopeMarkId } from "@aa/core";
import { currentScope, inScope } from "#src/index.ts";

const mark = (ismId: string, inScope: boolean, reason: string) => ({
  id: ScopeMarkId.generate(),
  ismId,
  inScope,
  reason,
});

describe("currentScope (FR-4)", () => {
  test("each control's newest mark is its scope, whatever order the marks come in", () => {
    const first = mark("ISM-9002", false, "Synthetic: no wireless in the boundary.");
    const other = mark("ISM-9001", false, "Synthetic: inherited from the cloud provider.");
    const second = mark("ISM-9002", true, "Synthetic: wireless added after the site visit.");
    expect(currentScope([second, other, first])).toEqual([other, second]);
    expect(currentScope([first, other, second])).toEqual([other, second]);
  });

  test("no marks, no scope changes", () => {
    expect(currentScope([])).toEqual([]);
  });
});

describe("inScope (FR-4)", () => {
  const control = (ismId: string) => ({
    ismId,
    revision: 1,
    updated: "Dec-26",
    statement: `Synthetic statement of ${ismId}.`,
    guidance: "",
    applicability: ["OS" as const],
    essentialEight: [],
    family: "Synthetic guideline",
    topic: "Synthetic topic",
  });
  const baseline = [control("ISM-9001"), control("ISM-9002"), control("ISM-9003")];

  test("drops the controls whose newest mark puts them out of scope", () => {
    const out = mark("ISM-9002", false, "Synthetic: no wireless in the boundary.");
    const back = mark("ISM-9003", false, "Synthetic: inherited.");
    const again = mark("ISM-9003", true, "Synthetic: no longer inherited.");
    expect(inScope(baseline, [out, back, again]).map((c) => c.ismId)).toEqual([
      "ISM-9001",
      "ISM-9003",
    ]);
  });

  test("no marks keep the whole baseline", () => {
    expect(inScope(baseline, [])).toEqual(baseline);
  });
});
