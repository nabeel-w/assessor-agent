import { describe, expect, test } from "bun:test";
import { ScopeMarkId } from "@aa/core";
import { currentScope } from "#src/index.ts";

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
