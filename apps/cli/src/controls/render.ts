import type { ControlsListJson } from "@aa/core";

/** Plain-text `aa controls list`: a heading, then one line per control. */
export function renderControlsText(list: ControlsListJson): string {
  const heading = `ISM ${list.ismVersion}, classification ${list.classification}: ${list.controls.length} controls\n`;
  const rows = list.controls.map(
    (control) =>
      `  ${control.ismId}  rev ${control.revision}  ${control.family} / ${control.topic}\n`,
  );
  return [heading, ...rows].join("");
}
