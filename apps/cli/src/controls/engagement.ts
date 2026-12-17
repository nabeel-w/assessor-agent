import { currentScope, diffReleases, type IsmSource, listControls } from "@aa/controls";
import {
  aaError,
  type Control,
  err,
  type IsmId,
  type IsmReleaseDiff,
  type IsmVersion,
  map,
  ok,
  type Result,
  type ScopeListJson,
  ScopeMarkId,
} from "@aa/core";
import { SCOPE_MARKS_TABLE } from "@aa/store";
import type { OpenEngagement } from "#src/engagement/session.ts";

/**
 * The change report from the engagement's pinned ISM release to `to` (FR-3; default: the newest
 * bundled), recorded in its audit log. The pin is not changed: only the assessor changes it.
 */
export async function reportChanges(
  opened: OpenEngagement,
  source: IsmSource,
  to: IsmVersion | undefined,
): Promise<Result<IsmReleaseDiff>> {
  const diff = diffReleases(source, opened.manifest.ismVersion, to);
  if (!diff.ok) return diff;
  const { from, added, removed, revised } = diff.value;
  const audited = await opened.log.append("assessor", {
    action: "ism.change_report",
    payload: {
      from,
      to: diff.value.to,
      added: added.length,
      removed: removed.length,
      revised: revised.length,
    },
  });
  return audited.ok ? diff : audited;
}

/** The engagement's current scope marks (FR-4): each marked control's newest mark. */
export async function scopeList(opened: OpenEngagement): Promise<Result<ScopeListJson>> {
  const marks = await opened.store.list(SCOPE_MARKS_TABLE);
  return map(marks, (all) => ({
    ismVersion: opened.manifest.ismVersion,
    classification: opened.manifest.classification,
    marks: currentScope(all).map(({ id: _id, ...mark }) => mark),
  }));
}

export interface ScopeChange {
  readonly ismId: IsmId;
  readonly inScope: boolean;
  readonly reason: string;
}

const NOT_IN_BASELINE = aaError(
  "USER_NOT_FOUND",
  "The control is not in the engagement's baseline of its pinned ISM release",
);

/**
 * Marks a control of the engagement's baseline in or out of scope with the assessor's reason
 * (FR-4). The `control.scope_marked` entry is written first, so no mark is ever stored without
 * one; then the mark. Returns the scope after the change.
 */
export async function markScope(
  opened: OpenEngagement,
  source: IsmSource,
  change: ScopeChange,
): Promise<Result<ScopeListJson>> {
  const { classification, ismVersion } = opened.manifest;
  const baseline = listControls(source, { classification, pinned: ismVersion });
  if (!baseline.ok) return baseline;
  if (!baseline.value.controls.some((control) => control.ismId === change.ismId)) {
    return err(NOT_IN_BASELINE);
  }
  const mark = { id: ScopeMarkId.generate(), ...change };
  const audited = await opened.log.append("assessor", {
    action: "control.scope_marked",
    payload: { markId: mark.id, ismId: mark.ismId, inScope: mark.inScope },
  });
  if (!audited.ok) return audited;
  const stored = await opened.store.insert(SCOPE_MARKS_TABLE, mark);
  return stored.ok ? scopeList(opened) : stored;
}

/**
 * The controls the engagement assesses: the baseline of its pinned release for its
 * classification, less the controls marked out of scope (FR-4), in baseline order.
 */
export async function scopedControls(
  opened: OpenEngagement,
  source: IsmSource,
): Promise<Result<Control[]>> {
  const { classification, ismVersion } = opened.manifest;
  const baseline = listControls(source, { classification, pinned: ismVersion });
  if (!baseline.ok) return baseline;
  const marks = await opened.store.list(SCOPE_MARKS_TABLE);
  if (!marks.ok) return marks;
  const out = new Set(currentScope(marks.value).flatMap((m) => (m.inScope ? [] : [m.ismId])));
  return ok(baseline.value.controls.filter((control) => !out.has(control.ismId)));
}
