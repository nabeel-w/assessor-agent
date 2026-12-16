import { type ControlMatrixRow, definedFields, type IsmId, ok } from "@aa/core";
import { type ControlRow, controlRows } from "#src/control-columns.ts";
import { isTabular } from "#src/own-text.ts";
import { type Column, defineRule, type FindingDraft } from "#src/rule.ts";

/**
 * FR-42, PRD task 3: the client's control spreadsheet, in whatever columns it uses, as one row
 * per control with its id in ISM form. Every spreadsheet or CSV whose header row names a control
 * id column and whose rows give ISM ids is read; the column mapping is the one the assessor
 * confirmed for the file, or else the one the headers suggest (each row says which). An id the
 * sheet wrote in another form is an `id-normalised` finding.
 */

const KINDS = ["id-normalised"] as const;
type Kind = (typeof KINDS)[number];

/** A control sheet's row as FR-42 reports it: its id in ISM form and the fields it gives. */
const matrixRow = (row: ControlRow & { readonly ismId: IsmId }): ControlMatrixRow => ({
  path: row.path,
  ismId: row.ismId,
  writtenAs: row.writtenAs,
  mapping: row.mapping,
  ...definedFields({
    title: row.cells.title || undefined,
    status: row.cells.status || undefined,
    statement: row.cells.statement || undefined,
    evidence: row.cells.evidence || undefined,
    quality: row.cells.quality || undefined,
    justification: row.cells.justification || undefined,
  }),
});

const hasIsmId = (row: ControlRow): row is ControlRow & { readonly ismId: IsmId } =>
  row.ismId !== undefined;

const normalisedFinding = (row: ControlMatrixRow): FindingDraft<Kind> => ({
  kind: "id-normalised",
  subject: row.ismId,
  paths: [row.path],
  quotes: [{ path: row.path, quote: row.writtenAs }],
  detail: `Written as "${row.writtenAs}"; normalises to ${row.ismId}.`,
});

const COLUMNS: readonly Column<ControlMatrixRow>[] = [
  { header: "Control", cell: (row) => row.ismId },
  { header: "Written as", cell: (row) => row.writtenAs },
  { header: "Topic", cell: (row) => row.title },
  { header: "Status", cell: (row) => row.status },
  { header: "Implementation statement", cell: (row) => row.statement },
  { header: "Evidence", cell: (row) => row.evidence },
  { header: "Evidence quality", cell: (row) => row.quality },
  { header: "Justification", cell: (row) => row.justification },
  { header: "File", cell: (row) => row.path },
  { header: "Column mapping", cell: (row) => row.mapping },
];

export const controlMatrix = defineRule({
  id: "FR-42",
  version: 1,
  title: "Client control matrix",
  kinds: KINDS,
  columns: COLUMNS,
  evaluate: (input) => {
    const rows = input.documents
      .filter(isTabular)
      .flatMap((document) => controlRows(document, input))
      .filter(hasIsmId)
      .map(matrixRow);
    const findings = rows.filter((row) => row.writtenAs !== row.ismId).map(normalisedFinding);
    return ok({ rows, findings });
  },
});
