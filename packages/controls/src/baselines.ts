import { Classification, type Control, err, type IsmId, ok, type Result } from "@aa/core";
import { malformed } from "#src/errors.ts";

export type Baselines = Readonly<Record<Classification, readonly IsmId[]>>;

/** The ids of the controls whose applicability names `classification`, sorted. */
const applicableIds = (controls: readonly Control[], classification: Classification) =>
  controls.filter((control) => control.applicability.includes(classification)).map((c) => c.ismId);

const sameIds = (a: readonly IsmId[], b: readonly IsmId[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * A snapshot is consistent when each baseline profile selects exactly the catalogue controls
 * whose applicability names that classification, so the profile and the catalogue can never
 * disagree about what is in scope.
 */
export function checkBaselines(controls: readonly Control[], baselines: Baselines): Result<void> {
  for (const classification of Classification.options) {
    if (!sameIds(baselines[classification], applicableIds(controls, classification))) {
      return err(malformed("ISM baseline profile disagrees with control applicability"));
    }
  }
  return ok(undefined);
}
