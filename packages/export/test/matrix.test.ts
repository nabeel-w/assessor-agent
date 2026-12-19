import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { CONTROLS_MATRIX_COLUMNS, ControlsMatrixRow } from "@aa/core";
import { readXlsx } from "hucre";
import { parseCsv } from "hucre/csv";
import {
  controlsMatrixCsv,
  controlsMatrixRow,
  controlsMatrixTable,
  controlsMatrixXlsx,
  type DecidedControls,
  loadDecidedControls,
} from "#src/index.ts";
import { clock, decidedEngagement, source } from "./matrix-support.ts";

/** The cell values of the synthetic engagement's matrix, as hucre reads the workbook back. */
const GOLDEN = join(import.meta.dir, "golden", "controls-matrix.json");

/** The synthetic engagement's decided controls, with the store closed. */
async function decided(): Promise<DecidedControls> {
  const engagement = await decidedEngagement();
  const loaded = unwrap(await loadDecidedControls(engagement.store, source));
  unwrap(await engagement.store.close());
  return loaded;
}

const cellsOf = async (bytes: Uint8Array) => {
  const workbook = await readXlsx(bytes);
  return workbook.sheets.map((sheet) => ({ name: sheet.name, rows: sheet.rows }));
};

describe("the controls matrix (P6-T1, FR-32)", () => {
  test("the XLSX reads back as the golden cell values", async () => {
    const xlsx = unwrap(await controlsMatrixXlsx(await decided(), clock.now()));
    expect(await cellsOf(xlsx)).toEqual(await Bun.file(GOLDEN).json());
  });

  test("the same decisions and time give the same bytes", async () => {
    const rows = await decided();
    const first = unwrap(await controlsMatrixXlsx(rows, clock.now()));
    const again = unwrap(await controlsMatrixXlsx(await decided(), clock.now()));
    expect(Buffer.from(again).equals(Buffer.from(first))).toBe(true);
  });

  test("the CSV holds the same table, each cell as text", async () => {
    const rows = await decided();
    const csv = new TextDecoder().decode(controlsMatrixCsv(rows));
    const expected = controlsMatrixTable(rows).map((row) =>
      row.length === 0 ? [""] : row.map((cell) => (cell === null ? "" : String(cell))),
    );
    expect(parseCsv(csv)).toEqual(expected);
  });

  test("its columns are ControlsMatrixRow's fields, in order, headed by their descriptions", async () => {
    expect(CONTROLS_MATRIX_COLUMNS.map((column) => column.key)).toEqual(
      Object.keys(ControlsMatrixRow.shape) as (keyof ControlsMatrixRow)[],
    );
    const table = controlsMatrixTable(await decided());
    expect(table[3]).toEqual(CONTROLS_MATRIX_COLUMNS.map((column) => column.header));
  });

  test("every row is a valid ControlsMatrixRow", async () => {
    for (const row of (await decided()).rows) {
      expect(ControlsMatrixRow.safeParse(controlsMatrixRow(row)).success).toBe(true);
    }
  });

  test("is marked with its label at the top and the bottom (SR-12)", async () => {
    const table = controlsMatrixTable(await decided());
    expect(table[0]).toEqual(["PROTECTED"]);
    expect(table.at(-1)).toEqual(["PROTECTED"]);
    expect(String(table[1]?.[0])).toContain(
      "(3 controls; 1 control in scope not yet decided left out)",
    );
  });

  test("text that looks like a formula stays text in both views", async () => {
    const rows = await decided();
    const [first, ...rest] = rows.rows;
    if (first === undefined) throw new Error("no rows");
    const formula = '=HYPERLINK("https://synthetic.invalid")';
    const hostile = { ...rows, rows: [{ ...first, justification: formula }, ...rest] };
    const csv = new TextDecoder().decode(controlsMatrixCsv(hostile));
    expect(csv).toContain(`'${formula.replaceAll('"', '""')}`);
    const xlsx = unwrap(await controlsMatrixXlsx(hostile, clock.now()));
    const cell = (await readXlsx(xlsx, { sparse: true })).sheets[0]?.cells?.get("4,10");
    expect(cell).toMatchObject({ type: "string", value: formula });
    expect(cell?.formula).toBeUndefined();
  });
});
