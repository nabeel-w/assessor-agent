import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { ismIdOf, matrixRows } from "#src/matrix.ts";
import { sheetRows } from "#src/sheet.ts";
import { workbook } from "./support.ts";

const HEADER = ["Control", "Implementation status", "Evidence quality", "Justification"];

describe("sheet rows", () => {
  test("reads each row once, taking off the rows a chunk carries over", () => {
    const rows = sheetRows(
      workbook("a.xlsx", [
        [1, [["Annex"], HEADER, ["ISM-0001", "Effective"]]],
        [
          1,
          [
            ["ISM-0001", "Effective"],
            ["ISM-0002", "Effective"],
          ],
        ],
        [2, [["ISM-0002", "Effective"]]],
      ]),
    );
    expect(rows.map((row) => [row.sheet, row.cells[0]])).toEqual([
      [1, "Annex"],
      [1, "Control"],
      [1, "ISM-0001"],
      [1, "ISM-0002"],
      [2, "ISM-0002"],
    ]);
  });
});

describe("matrix rows", () => {
  test("map each row after a header to its columns, in any layout", () => {
    const rows = matrixRows([
      workbook("annex.xlsx", [
        [1, [["Notes"], ["Status", "Owner"], HEADER, ["ism-0974", "Effective", "", "Why"]]],
        [2, [["ISM-0001", "Effective"]]],
      ]),
      workbook("other.xlsx", [
        [
          1,
          [
            ["Risk", "Status"],
            ["R-1", "Open"],
          ],
        ],
      ]),
    ]);
    expect(rows).toEqual([
      {
        path: "annex.xlsx",
        sheet: 1,
        control: "ism-0974",
        ismId: "ISM-0974",
        cells: {
          control: "ism-0974",
          topic: "",
          outcome: "Effective",
          statement: "",
          evidence: "",
          quality: "",
          justification: "Why",
        },
      },
    ]);
  });

  test("an ISM id is read in any case and separator, or as digits alone", () => {
    expect(
      ["ISM-1173", "ism-1173", "ISM 1173", "ISM_1173", "1173", "ism-974"].map(ismIdOf),
    ).toEqual(["ISM-1173", "ISM-1173", "ISM-1173", "ISM-1173", "ISM-1173", "ISM-0974"]);
    expect(["R-15", "ISM-12345", "Control", ""].map(ismIdOf)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9999 }), (n) => {
        const id = `ISM-${String(n).padStart(4, "0")}`;
        expect(ismIdOf(id)).toBe(id);
        expect(ismIdOf(String(n))).toBe(id);
      }),
    );
  });
});
