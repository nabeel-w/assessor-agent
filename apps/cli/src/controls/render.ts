import type { ControlsListJson, IsmReleaseDiff, ScopeListJson } from "@aa/core";

/** Plain-text `aa controls list`: a heading, then one line per control. */
export function renderControlsText(list: ControlsListJson): string {
  const heading = `ISM ${list.ismVersion}, classification ${list.classification}: ${list.controls.length} controls\n`;
  const rows = list.controls.map(
    (control) =>
      `  ${control.ismId}  rev ${control.revision}  ${control.family} / ${control.topic}\n`,
  );
  return [heading, ...rows].join("");
}

/** Plain-text `aa controls diff`: the counts, then one line per changed control. */
export function renderDiffText(diff: IsmReleaseDiff): string {
  const heading = `ISM ${diff.from} to ${diff.to}: ${diff.added.length} added, ${diff.removed.length} removed, ${diff.revised.length} revised\n`;
  const rows = [
    ...diff.added.map((id) => `  added    ${id}\n`),
    ...diff.removed.map((id) => `  removed  ${id}\n`),
    ...diff.revised.map(
      (r) =>
        `  revised  ${r.ismId}  rev ${r.fromRevision} to ${r.toRevision}${r.statementChanged ? ", statement changed" : ""}\n`,
    ),
  ];
  return [heading, ...rows].join("");
}

/** `aa controls diff --engagement`: the report, and that the pin stays as it was. */
export const renderPinnedDiffText = (diff: IsmReleaseDiff): string =>
  `${renderDiffText(diff)}The engagement stays pinned to ISM ${diff.from}; this report is in its audit log.\n`;

/** Plain-text `aa controls scope`: a heading, then each marked control with its reason. */
export function renderScopeText(scope: ScopeListJson): string {
  const heading = `ISM ${scope.ismVersion}, classification ${scope.classification}: ${scope.marks.length} controls marked\n`;
  const rows = scope.marks.map(
    (mark) => `  ${mark.ismId}  ${mark.inScope ? "in " : "out"}  ${mark.reason}\n`,
  );
  return [heading, ...rows].join("");
}
