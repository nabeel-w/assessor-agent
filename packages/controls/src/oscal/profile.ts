import { err, type IsmId, ok, type Result } from "@aa/core";
import { malformed } from "#src/errors.ts";
import { ismIdFromOscal, isPrincipleId } from "#src/oscal/ids.ts";
import type { OscalProfile } from "#src/oscal/schema.ts";

/** The ISM ids a baseline profile selects, once each and sorted; principles are left out. */
export function baselineIds(profile: OscalProfile): Result<IsmId[]> {
  const ids = new Set<IsmId>();
  for (const imported of profile.imports) {
    for (const include of imported["include-controls"]) {
      for (const id of include["with-ids"]) {
        if (isPrincipleId(id)) continue;
        const ismId = ismIdFromOscal(id);
        if (ismId === undefined) return err(malformed("ISM baseline profile has a malformed id"));
        ids.add(ismId);
      }
    }
  }
  return ok([...ids].sort());
}
