import { fromPromise, type Result } from "@aa/core";
import { type CellValue, writeXlsx } from "hucre";
import type { Cell, RuleOutput, Table } from "#src/rule.ts";
import { engineText, findingsTable, skippedText } from "#src/views/tables.ts";

/**
 * The XLSX view of rule outputs (hucre, the approved XLSX library): a Findings sheet with every
 * output's findings, then one sheet per output, headed by the engine that produced it (FR-50).
 * Text is written as text, never as a formula. The workbook is returned in memory: writing it to
 * disk is the caller's, through an encrypted export (BUILD-SPEC, boundary 3).
 */

/** Excel's limit on a sheet name. */
const SHEET_NAME_MAX = 31;

/** Characters Excel forbids in a sheet name; hucre refuses the whole workbook for one. */
const SHEET_NAME_FORBIDDEN = /[[\]:*?/\\]/g;

const cellValue = (cell: Cell): CellValue => (cell === undefined ? null : cell);

const tableRows = (table: Table): CellValue[][] => [
  [...table.headers],
  ...table.rows.map((row) => row.map(cellValue)),
];

const sheetName = (output: RuleOutput) =>
  `${output.ruleId} ${output.title}`
    .replace(SHEET_NAME_FORBIDDEN, "-")
    .slice(0, SHEET_NAME_MAX)
    .trim();

/** The workbook of `outputs`; INTERNAL_UNEXPECTED if the writer fails. */
export function toXlsx(outputs: readonly RuleOutput[]): Promise<Result<Uint8Array>> {
  const findings = outputs.flatMap((output) => output.findings);
  return fromPromise(
    writeXlsx({
      sheets: [
        { name: "Findings", rows: tableRows(findingsTable(findings)) },
        ...outputs.map((output) => {
          const skipped = skippedText(output);
          return {
            name: sheetName(output),
            rows: [
              ["Produced by", engineText(output.engine)],
              skipped === undefined ? [] : [skipped],
              ...tableRows(output.table),
            ],
          };
        }),
      ],
    }),
  );
}
