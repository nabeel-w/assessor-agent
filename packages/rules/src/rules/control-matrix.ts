import {
  type ColumnMapping,
  ControlColumn,
  type ControlMatrixRow,
  definedFields,
  type MappingState,
  ok,
} from "@aa/core";
import { normaliseIsmId, proposeColumnMapping } from "#src/control-columns.ts";
import type { RuleDocument, RuleInput } from "#src/input.ts";
import { isTabular, type PagedLine, pagedLines } from "#src/own-text.ts";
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

const cellsOf = (line: PagedLine) => line.text.split("\t").map((cell) => cell.trim());

/** A sheet's header row and the mapping to read its rows with. */
interface Layout {
  readonly header: number;
  readonly mapping: ColumnMapping;
}

/** The header row the assessor's mapping names: the first row holding its control id header. */
function confirmedLayout(lines: readonly PagedLine[], mapping: ColumnMapping): Layout | undefined {
  const header = lines.findIndex((line) => cellsOf(line).includes(mapping.controlId ?? ""));
  return header === -1 ? undefined : { header, mapping };
}

/**
 * The first row whose headers name a control id column that a later row fills with an id
 * written with the ISM prefix, so a column of plain numbers alone never makes a control sheet.
 */
function proposedLayout(lines: readonly PagedLine[]): Layout | undefined {
  for (const [header, line] of lines.entries()) {
    const headers = cellsOf(line);
    const mapping = proposeColumnMapping(headers);
    const column = headers.indexOf(mapping.controlId ?? "");
    if (column === -1) continue;
    const ids = lines.slice(header + 1).map((row) => normaliseIsmId(cellsOf(row)[column] ?? ""));
    if (ids.some((id) => id?.prefixed === true)) return { header, mapping };
  }
  return undefined;
}

/** The controls of one sheet (or CSV), read with `layout`. */
function sheetRows(
  path: string,
  lines: readonly PagedLine[],
  layout: Layout,
  state: MappingState,
): ControlMatrixRow[] {
  const headers = cellsOf(lines[layout.header] as PagedLine);
  const columnOf = (field: ControlColumn) => {
    const header = layout.mapping[field];
    return header === undefined ? -1 : headers.indexOf(header);
  };
  const columns = ControlColumn.options.map((field) => [field, columnOf(field)] as const);
  const idColumn = columnOf("controlId");
  return lines.slice(layout.header + 1).flatMap((line) => {
    const cells = cellsOf(line);
    const writtenAs = cells[idColumn] ?? "";
    const id = normaliseIsmId(writtenAs);
    if (id === undefined) return [];
    const fields = Object.fromEntries(
      columns
        .filter(([field, column]) => field !== "controlId" && column !== -1)
        .map(([field, column]) => [field, cells[column] || undefined]),
    );
    return [{ path, ismId: id.ismId, writtenAs, mapping: state, ...definedFields(fields) }];
  });
}

/** Every control row of one file, sheet by sheet. */
function documentRows(document: RuleDocument, input: RuleInput): ControlMatrixRow[] {
  const path = document.file.originalPath;
  const confirmed = input.columnMappings?.find((mapping) => mapping.path === path);
  const sheets = Map.groupBy(pagedLines(document), (line) => line.page);
  return [...sheets.values()].flatMap((lines) => {
    const layout =
      confirmed === undefined ? proposedLayout(lines) : confirmedLayout(lines, confirmed.columns);
    if (layout === undefined) return [];
    return sheetRows(path, lines, layout, confirmed === undefined ? "proposed" : "confirmed");
  });
}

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
      .flatMap((document) => documentRows(document, input));
    const findings = rows.filter((row) => row.writtenAs !== row.ismId).map(normalisedFinding);
    return ok({ rows, findings });
  },
});
