import type { DecidedControl, DecidedControls } from "#src/decided.ts";
import {
  heading,
  note,
  type ReportBlock,
  type ReportSection,
  section,
  table,
  text,
  withOutcome,
} from "#src/report-model.ts";

/**
 * The report draft's findings (#173), in the layout of ASD's IRAP Assessment Report Template V1.0
 * (2025): section 7.8's four control-overview tables in ASD's own columns, and section 8.1's
 * detailed findings grouped by ISM guideline. Every cell comes from an assessor decision or the
 * assessor's control details (principle P4); a column the assessor has not filled in yet is left
 * empty and a note says how to fill it (`d` on the review screen).
 */

const DESCRIPTION = "Description";

/** The business-decision rationale, when the assessor recorded one: the control is in 7.8.2. */
const byBusinessDecision = (row: DecidedControl) =>
  row.outcome.outcome === "Not implemented" && row.details?.businessDecision !== undefined;

/** One table of 7.8, or a line saying there is nothing of its kind. */
function overviewTable(
  title: string,
  headers: readonly string[],
  rows: readonly DecidedControl[],
  cells: (row: DecidedControl) => readonly string[],
): ReportBlock[] {
  return [
    heading(title),
    rows.length === 0
      ? text("None.")
      : table(
          headers,
          rows.map((row) => [row.control.ismId, row.control.statement, ...cells(row)]),
        ),
  ];
}

/** A note naming how many rows still lack what only the assessor can write. */
function missing(
  rows: readonly DecidedControl[],
  has: (row: DecidedControl) => boolean,
  what: string,
) {
  const count = rows.filter((row) => !has(row)).length;
  if (count === 0) return [];
  const noun = count === 1 ? "control has" : "controls have";
  return [
    note(
      `For the assessor: ${count} ${noun} no ${what} yet; press d on the review screen to record it.`,
    ),
  ];
}

export function controlOverview(decided: DecidedControls): ReportSection {
  const alternate = withOutcome(decided.rows, ["Alternate control"]);
  const notImplemented = withOutcome(decided.rows, ["Not implemented"]);
  const business = notImplemented.filter(byBusinessDecision);
  const remediate = withOutcome(decided.rows, ["Ineffective", "Not implemented"]).filter(
    (row) => !byBusinessDecision(row),
  );
  const blind = withOutcome(decided.rows, ["No visibility"]);
  const remediation = (row: DecidedControl) => row.details?.remediation ?? "";
  return section("7.8 Control overview", [
    ...overviewTable(
      "Alternate security controls",
      ["Control number(s)", DESCRIPTION, "Description of alternate control"],
      alternate,
      (row) => [row.details?.implementation ?? row.justification ?? ""],
    ),
    ...overviewTable(
      "Controls not implemented due to business decision",
      [
        "Control number(s)",
        DESCRIPTION,
        "Operational requirements rationale and mitigating factors",
      ],
      business,
      (row) => [row.details?.businessDecision ?? ""],
    ),
    ...overviewTable(
      "Controls requiring remediation",
      ["Control number(s)", DESCRIPTION, "Recommended remediation", "Expected remediation date"],
      remediate,
      (row) => [remediation(row), row.details?.remediationDue ?? ""],
    ),
    ...missing(
      remediate,
      (row) => row.details?.remediation !== undefined,
      "recommended remediation",
    ),
    ...overviewTable(
      "Controls with no visibility",
      ["Control number(s)", DESCRIPTION, "Recommended remediation"],
      blind,
      (row) => [remediation(row)],
    ),
    ...missing(blind, (row) => row.details?.remediation !== undefined, "recommended remediation"),
  ]);
}

/** Who is responsible, with the provider's name when one is: `Shared (Synthetic Cloud)`. */
const responsibility = (row: DecidedControl) => {
  const who = row.details?.responsibility;
  if (who === undefined) return "";
  return row.details?.provider === undefined ? who : `${who} (${row.details.provider})`;
};

/** The decided controls by ISM guideline, in the order the guidelines first appear. */
function byGuideline(rows: readonly DecidedControl[]): Map<string, DecidedControl[]> {
  const groups = new Map<string, DecidedControl[]>();
  for (const row of rows) {
    groups.set(row.control.family, [...(groups.get(row.control.family) ?? []), row]);
  }
  return groups;
}

export function detailedFindings(decided: DecidedControls): ReportSection {
  const groups = [...byGuideline(decided.rows)];
  return section("8.1 Assessment of ISM guidelines", [
    ...(groups.length === 0 ? [text("No control has an assessor decision yet.")] : []),
    ...groups.flatMap(([guideline, rows]) => [
      heading(guideline),
      table(
        [
          "Control",
          "Outcome",
          "Implementation",
          "Responsibility",
          "Assessment method",
          "Justification",
        ],
        rows.map((row) => [
          row.control.ismId,
          row.outcome.outcome,
          row.details?.implementation ?? "",
          responsibility(row),
          row.details?.methods.join(", ") ?? "",
          row.justification ?? "",
        ]),
      ),
    ]),
  ]);
}
