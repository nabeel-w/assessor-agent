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

/** A sheet name Excel takes: no forbidden character, no apostrophe at either end, never empty. */
const cleanName = (name: string, max: number) =>
  name
    .replace(SHEET_NAME_FORBIDDEN, "-")
    .slice(0, max)
    .replace(/^[\s']+|[\s']+$/g, "") || "Output";

/**
 * Each output's sheet name, unique against `Findings` and every other, ignoring case as Excel
 * does: a clash gets ` (2)`, ` (3)` and so on, the name shortened to leave room for it.
 */
function sheetNames(outputs: readonly RuleOutput[]): string[] {
  const taken = new Set(["findings"]);
  return outputs.map((output) => {
    const base = `${output.ruleId} ${output.title}`;
    let name = cleanName(base, SHEET_NAME_MAX);
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      name = `${cleanName(base, SHEET_NAME_MAX - suffix.length)}${suffix}`;
    }
    taken.add(name.toLowerCase());
    return name;
  });
}

/** The workbook of `outputs`; INTERNAL_UNEXPECTED if the writer fails. */
export function toXlsx(outputs: readonly RuleOutput[]): Promise<Result<Uint8Array>> {
  const findings = outputs.flatMap((output) => output.findings);
  const names = sheetNames(outputs);
  return fromPromise(
    writeXlsx({
      sheets: [
        { name: "Findings", rows: tableRows(findingsTable(findings)) },
        ...outputs.map((output, index) => {
          const skipped = skippedText(output);
          return {
            name: names[index] ?? "Output",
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
