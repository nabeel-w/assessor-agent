import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { SMOKE_CONTROLS, smokeScope } from "#src/index.ts";
import { packLabels } from "./support/pack/labels.ts";

const labels = packLabels();
const labelled = new Set(labels.controls.map((control) => control.ismId));
const outcomes = new Set(labels.controls.map((control) => control.outcome));
const outcomeOf = new Map(labels.controls.map((control) => [control.ismId, control.outcome]));

describe("smokeScope", () => {
  test("picks about 20 labelled controls covering every labelled outcome, sorted by id", () => {
    const scope = smokeScope(labels);
    expect(scope).toHaveLength(SMOKE_CONTROLS);
    expect(scope.every((id) => labelled.has(id))).toBe(true);
    expect(new Set(scope.map((id) => outcomeOf.get(id)))).toEqual(outcomes);
    expect(scope).toEqual([...scope].sort((a, b) => a.localeCompare(b)));
  });

  test("the same labels always give the same subset, whatever their order", () => {
    const reversed = { ...labels, controls: [...labels.controls].reverse() };
    expect(smokeScope(reversed)).toEqual(smokeScope(labels));
  });

  test("any size gives that many distinct controls, or all of them, every outcome once there is room", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: labels.controls.length + 10 }), (size) => {
        const scope = smokeScope(labels, size);
        expect(scope).toHaveLength(Math.min(size, labels.controls.length));
        expect(new Set(scope).size).toBe(scope.length);
        if (size >= outcomes.size) {
          expect(new Set(scope.map((id) => outcomeOf.get(id)))).toEqual(outcomes);
        }
      }),
    );
  });
});
