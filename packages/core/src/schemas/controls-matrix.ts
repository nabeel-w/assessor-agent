import { z } from "zod";
import { EngagementId } from "#src/ids.ts";
import { AssessmentOutcome, DecisionAction, EvidenceQuality } from "#src/schemas/assessment.ts";
import { RedactionNotice } from "#src/schemas/export-checks.ts";
import { Classification, IsmId, IsmVersion } from "#src/schemas/ism.ts";
import { Count, IsoInstant } from "#src/schemas/records.ts";

/**
 * The controls matrix `aa export` writes (P6-T1; PRD FR-32, SR-12; principles P4 and P7): one row
 * per control an assessor decided, never a proposal's outcome. `ControlsMatrixRow` is the one
 * definition of its columns: their order is the schema's, their headers its descriptions, so the
 * XLSX and CSV views cannot drift from it. The column set awaits the adviser's review against
 * ASD's current templates (BUILD-SPEC P6-T1).
 */

/**
 * The files `aa export` keeps encrypted in the engagement's `exports/` folder, by name: the
 * controls matrix (P6-T1) and the report draft (P6-T2, FR-33).
 */
export const ExportName = z.enum([
  "controls-matrix.xlsx",
  "controls-matrix.csv",
  "report-draft.docx",
  "report-draft.md",
]);
export type ExportName = z.infer<typeof ExportName>;

/** One row of the matrix: a decided control, its cells as written. */
export const ControlsMatrixRow = z.strictObject({
  ismId: IsmId.describe("Control"),
  revision: z.int().nonnegative().describe("Revision"),
  statement: z.string().min(1).describe("Control statement"),
  applicability: z.string().describe("Applicability"),
  outcome: AssessmentOutcome.describe("Outcome"),
  evidenceQuality: EvidenceQuality.optional().describe("Evidence quality"),
  justification: z.string().optional().describe("Justification"),
  evidence: z.string().optional().describe("Evidence references"),
  decision: DecisionAction.describe("Assessor decision"),
  decidedBy: z.string().min(1).describe("Decided by"),
  decidedAt: IsoInstant.describe("Decided at"),
});
export type ControlsMatrixRow = z.infer<typeof ControlsMatrixRow>;

/** One column of the matrix: the row field it shows and its header. */
export interface ControlsMatrixColumn {
  readonly key: keyof ControlsMatrixRow;
  readonly header: string;
}

/** The matrix's columns, in order, from `ControlsMatrixRow`. */
export const CONTROLS_MATRIX_COLUMNS: readonly ControlsMatrixColumn[] = Object.entries(
  ControlsMatrixRow.shape,
).map(([key, schema]) => ({
  key: key as keyof ControlsMatrixRow,
  header: schema.description ?? key,
}));

/**
 * `aa export --json`: what was exported. `label` is the highest classification of the inputs
 * (SR-12). `undecided` counts the controls in scope with no assessor decision: with any, the
 * export is refused unless `--partial` asked for the decided rows alone. `written` is true when
 * `--out` wrote the files in clear; never the path. `redactions` lists the personal information
 * the redaction check found in what was exported (FR-49), for the assessor to check; a secret
 * stops the export instead.
 */
export const ExportReport = z.strictObject({
  engagementId: EngagementId,
  ismVersion: IsmVersion,
  label: Classification,
  rows: Count,
  undecided: Count,
  partial: z.boolean(),
  files: z.array(ExportName),
  written: z.boolean(),
  redactions: z.array(RedactionNotice),
});
export type ExportReport = z.infer<typeof ExportReport>;
