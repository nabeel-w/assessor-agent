import { IsmId, type MatrixColumn } from "@aa/core";
import type { RuleDocument } from "#src/input.ts";
import { inPathOrder } from "#src/order.ts";
import { type SheetRow, sheetRows } from "#src/sheet.ts";

/**
 * A controls matrix as the rules read it, from a spreadsheet in any column layout: the client's
 * SSP annex or the assessor's own matrix. A sheet is a matrix from its header row on, which names
 * a control column and an outcome column; each later row with a control is one matrix row.
 */

/** One row of a matrix: where it is, the control as written, and the cells lint reads. */
export interface MatrixRow {
  readonly path: string;
  readonly sheet: number;
  /** The control cell as the row writes it. */
  readonly control: string;
  /** The control as an ISM id, where it reads as one (`ism-0974`, `ISM 1173`, `1546`). */
  readonly ismId?: IsmId;
  /** Each column's cell; an empty cell is "". */
  readonly cells: Readonly<Record<MatrixColumn, string>>;
}

/** The headers each column goes by, lower case. */
const HEADERS: Readonly<Record<MatrixColumn, readonly string[]>> = {
  control: ["control", "control id", "ism control", "ism id", "ism control id", "identifier"],
  topic: ["topic", "description", "control description", "title"],
  outcome: ["outcome", "assessment outcome", "implementation status", "status", "effectiveness"],
  statement: ["implementation statement", "implementation", "statement"],
  evidence: ["evidence", "evidence reference", "evidence references", "evidence reviewed"],
  quality: ["evidence quality", "quality", "quality of evidence"],
  justification: ["justification", "rationale", "assessor comments", "assessor comment"],
};

const COLUMNS = Object.keys(HEADERS) as MatrixColumn[];

const headerText = (cell: string) => cell.toLowerCase().replace(/\s+/g, " ");

/** Each column's index in a header row, if the row names a control and an outcome column. */
function headerOf(row: SheetRow): Partial<Record<MatrixColumn, number>> | undefined {
  const found: Partial<Record<MatrixColumn, number>> = {};
  row.cells.forEach((cell, index) => {
    const column = COLUMNS.find((name) => HEADERS[name].includes(headerText(cell)));
    if (column !== undefined && found[column] === undefined) found[column] = index;
  });
  return found.control === undefined || found.outcome === undefined ? undefined : found;
}

const ISM_ID = /^(?:ism)?[\s_-]*(\d{1,4})$/i;

/** `raw` as an ISM id: an `ISM` prefix in any case and separator, or digits alone, padded to 4. */
export function ismIdOf(raw: string): IsmId | undefined {
  const digits = ISM_ID.exec(raw.trim())?.[1];
  return digits === undefined ? undefined : IsmId.parse(`ISM-${digits.padStart(4, "0")}`);
}

/** The matrix rows of one spreadsheet: every row with a control after a header row. */
function rowsOf(document: RuleDocument): MatrixRow[] {
  const rows: MatrixRow[] = [];
  let header: { sheet: number; columns: Partial<Record<MatrixColumn, number>> } | undefined;
  for (const row of sheetRows(document)) {
    const columns = headerOf(row);
    if (columns !== undefined) {
      header = { sheet: row.sheet, columns };
      continue;
    }
    if (header?.sheet !== row.sheet) continue;
    const at = header.columns;
    const cell = (column: MatrixColumn) => {
      const index = at[column];
      return index === undefined ? "" : (row.cells[index] ?? "");
    };
    const control = cell("control");
    if (control === "") continue;
    const ismId = ismIdOf(control);
    rows.push({
      path: document.file.originalPath,
      sheet: row.sheet,
      control,
      ...(ismId === undefined ? {} : { ismId }),
      cells: Object.fromEntries(COLUMNS.map((column) => [column, cell(column)])) as Record<
        MatrixColumn,
        string
      >,
    });
  }
  return rows;
}

/** Every matrix row in the evidence, file by file in path order. */
export function matrixRows(documents: readonly RuleDocument[]): MatrixRow[] {
  return inPathOrder(documents).flatMap(rowsOf);
}
