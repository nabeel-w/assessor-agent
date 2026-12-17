import {
  type AssessmentOutcome,
  CLASSIFICATION_MARKING,
  type DocumentsReviewedRow,
  highestClassification,
} from "@aa/core";
import type { DecidedControl, DecidedControls } from "#src/decided.ts";

/**
 * The IRAP report draft (P6-T2, FR-33, FR-49): the sections the PRD names (system overview,
 * boundary, strengths, weaknesses, limitations, recommendations) and the documents-reviewed
 * appendix, built only from what the assessors decided (principle P4). A proposal is never read.
 * Every section is marked as a draft until the assessor approves it; what only the assessor can
 * write is a note saying so, never wording made up here. Recommendations state the intent of
 * each weak control, as the CAF asks, not a fix. The Markdown and DOCX views render this model.
 */

/** One block of a section: plain text, a note to the assessor (shown in italics), or a table. */
export type ReportBlock =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "note"; readonly text: string }
  | {
      readonly kind: "table";
      readonly headers: readonly string[];
      readonly rows: readonly (readonly string[])[];
    };

export interface ReportSection {
  readonly title: string;
  readonly blocks: readonly ReportBlock[];
}

export interface ReportDraft {
  /** The classification marking, at the top and foot of every view (SR-12). */
  readonly marking: string;
  readonly title: string;
  /** Says it is a draft built from assessor decisions, and what it covers. */
  readonly notice: string;
  readonly sections: readonly ReportSection[];
}

/** What the report reads besides the decided controls. */
export interface ReportInput {
  readonly decided: DecidedControls;
  /** The documents-reviewed appendix rows (the FR-49 rule's output), in its order. */
  readonly documentsReviewed: readonly DocumentsReviewedRow[];
  /** When the draft was built, as an ISO instant. */
  readonly at: string;
}

export const DRAFT_NOTE = "Draft: not yet approved by the assessor.";

const text = (value: string): ReportBlock => ({ kind: "text", text: value });
const note = (value: string): ReportBlock => ({ kind: "note", text: value });
const table = (headers: readonly string[], rows: readonly (readonly string[])[]): ReportBlock => ({
  kind: "table",
  headers,
  rows,
});

const controls = (count: number) => `${count} ${count === 1 ? "control" : "controls"}`;

const withOutcome = (rows: readonly DecidedControl[], outcomes: readonly AssessmentOutcome[]) =>
  rows.filter((row) => outcomes.includes(row.outcome.outcome));

/** Control, outcome and justification, the columns most sections show. */
const outcomeTable = (rows: readonly DecidedControl[]): ReportBlock =>
  table(
    ["Control", "Outcome", "Justification"],
    rows.map((row) => [row.control.ismId, row.outcome.outcome, row.justification ?? ""]),
  );

/** One section; with no rows of its kind, a line saying so stands in for its table. */
const section = (title: string, blocks: readonly ReportBlock[]): ReportSection => ({
  title,
  blocks: [note(DRAFT_NOTE), ...blocks],
});

function overview(decided: DecidedControls): ReportSection {
  const inScope = decided.rows.length + decided.undecided.length;
  const counts = new Map<AssessmentOutcome, number>();
  for (const row of decided.rows) {
    counts.set(row.outcome.outcome, (counts.get(row.outcome.outcome) ?? 0) + 1);
  }
  return section("System overview", [
    text(
      `The assessment covered the ${decided.classification} baseline of the ISM, release ${decided.ismVersion}: ${controls(inScope)} in scope, ${decided.rows.length} with an assessor decision.`,
    ),
    table(
      ["Outcome", "Controls"],
      [...counts].map(([outcome, count]) => [outcome, String(count)]),
    ),
    note("For the assessor: describe the system's purpose, users, hosting and the data it holds."),
  ]);
}

function boundary(decided: DecidedControls): ReportSection {
  const notApplicable = withOutcome(decided.rows, ["Not applicable"]);
  const out = decided.outOfScope;
  return section("Assessment boundary", [
    text(
      out.length === 0
        ? "The assessor placed no control of the baseline out of scope."
        : `The assessor placed ${controls(out.length)} of the baseline out of scope:`,
    ),
    ...(out.length === 0
      ? []
      : [
          table(
            ["Control", "Reason"],
            out.map((mark) => [mark.ismId, mark.reason]),
          ),
        ]),
    ...(notApplicable.length === 0
      ? []
      : [
          text("Controls the assessor found not applicable to the system:"),
          outcomeTable(notApplicable),
        ]),
    note(
      "For the assessor: describe the system's components, interfaces and what lies outside it.",
    ),
  ]);
}

function strengths(decided: DecidedControls): ReportSection {
  const rows = withOutcome(decided.rows, ["Effective", "Alternate control"]);
  return section("Strengths", [
    rows.length === 0
      ? text("No control was assessed as Effective or met by an alternate control.")
      : table(
          ["Control", "Outcome", "Evidence quality", "Justification"],
          rows.map((row) => [
            row.control.ismId,
            row.outcome.outcome,
            row.evidenceQuality ?? "",
            row.justification ?? "",
          ]),
        ),
  ]);
}

const weak = (decided: DecidedControls) =>
  withOutcome(decided.rows, ["Ineffective", "Not implemented"]);

function weaknesses(decided: DecidedControls): ReportSection {
  const rows = weak(decided);
  return section("Weaknesses", [
    rows.length === 0
      ? text("No control was assessed as Ineffective or Not implemented.")
      : outcomeTable(rows),
    note("For the assessor: describe the impact of each weakness. Assessors do not rate risk."),
  ]);
}

function limitations(decided: DecidedControls): ReportSection {
  const rows = withOutcome(decided.rows, ["Not assessed", "No visibility"]);
  const { undecided } = decided;
  return section("Limitations", [
    rows.length === 0
      ? text("Every decided control was assessed with visibility of its evidence.")
      : outcomeTable(rows),
    ...(undecided.length === 0
      ? []
      : [
          text(
            `Not covered, for want of an assessor decision when this draft was built: ${controls(undecided.length)} in scope (${undecided.join(", ")}).`,
          ),
        ]),
  ]);
}

function recommendations(decided: DecidedControls): ReportSection {
  const rows = weak(decided);
  return section("Recommendations", [
    rows.length === 0
      ? text("No weakness calls for a recommendation.")
      : text("For each weakness, the intent of the control to meet:"),
    ...(rows.length === 0
      ? []
      : [
          table(
            ["Control", "Intent to meet"],
            rows.map((row) => [row.control.ismId, row.control.statement]),
          ),
        ]),
  ]);
}

function documentsReviewed(rows: readonly DocumentsReviewedRow[]): ReportSection {
  return section("Appendix A: Documents reviewed", [
    rows.length === 0
      ? text("No evidence was ingested.")
      : table(
          ["Document", "Document ID", "Version", "Approved", "Marking", "SHA-256"],
          rows.map((row) => [
            row.title ?? row.path,
            row.documentId ?? "",
            row.version ?? "",
            row.approved ?? "",
            row.label,
            row.sha256,
          ]),
        ),
  ]);
}

/** The report draft: its marking, notice and sections, in the PRD's order. */
export function reportDraft(input: ReportInput): ReportDraft {
  const { decided } = input;
  const label = highestClassification(
    decided.label,
    input.documentsReviewed.map((row) => row.label),
  );
  return {
    marking: CLASSIFICATION_MARKING[label],
    title: "IRAP assessment report: draft sections",
    notice: `DRAFT built by aa at ${input.at} for engagement ${decided.engagementId} from assessor decisions only. No section is approved yet: the assessor reviews, edits and approves each one before it goes into ASD's IRAP Assessment Report Template.`,
    sections: [
      overview(decided),
      boundary(decided),
      strengths(decided),
      weaknesses(decided),
      limitations(decided),
      recommendations(decided),
      documentsReviewed(input.documentsReviewed),
    ],
  };
}
