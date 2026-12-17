import {
  andThen,
  type Control,
  type IsmId,
  type IsmReleaseDiff,
  type IsmVersion,
  ok,
  type Result,
  type RevisedControl,
} from "@aa/core";
import { bundledVersions, selectVersion } from "#src/registry.ts";
import { type IsmSnapshot, loadSnapshot } from "#src/snapshot.ts";
import type { IsmSource } from "#src/source.ts";

const byId = (controls: readonly Control[]) =>
  new Map(controls.map((control) => [control.ismId, control]));

const sortedIds = (ids: Iterable<IsmId>): IsmId[] => [...ids].sort();

/**
 * What changed from release `from` to release `to` (FR-3): controls added, controls removed, and
 * controls in both whose revision or statement changed. Pure and deterministic: ids are sorted,
 * and swapping the two releases swaps added with removed.
 */
export function diffSnapshots(from: IsmSnapshot, to: IsmSnapshot): IsmReleaseDiff {
  const [before, after] = [byId(from.controls), byId(to.controls)];
  const revised: RevisedControl[] = [];
  for (const ismId of sortedIds(after.keys())) {
    const [old, current] = [before.get(ismId), after.get(ismId)];
    if (old === undefined || current === undefined) continue;
    const statementChanged = old.statement !== current.statement;
    if (old.revision === current.revision && !statementChanged) continue;
    revised.push({
      ismId,
      fromRevision: old.revision,
      toRevision: current.revision,
      statementChanged,
    });
  }
  return {
    from: from.manifest.version,
    to: to.manifest.version,
    added: sortedIds([...after.keys()].filter((id) => !before.has(id))),
    removed: sortedIds([...before.keys()].filter((id) => !after.has(id))),
    revised,
  };
}

/**
 * The change report between two bundled releases; `to` defaults to the newest. Either release
 * missing from this build is USER_NOT_FOUND, as a pin this build lacks is.
 */
export function diffReleases(
  source: IsmSource,
  from: IsmVersion,
  to: IsmVersion | undefined,
): Result<IsmReleaseDiff> {
  return andThen(bundledVersions(source.assets), (available) => {
    const fromVersion = selectVersion(available, from);
    if (!fromVersion.ok) return fromVersion;
    const toVersion = selectVersion(available, to);
    if (!toVersion.ok) return toVersion;
    const before = loadSnapshot(source, fromVersion.value);
    if (!before.ok) return before;
    return andThen(loadSnapshot(source, toVersion.value), (after) =>
      ok(diffSnapshots(before.value, after)),
    );
  });
}
