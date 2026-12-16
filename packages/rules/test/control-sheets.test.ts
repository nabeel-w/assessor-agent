import { describe, expect, test } from "bun:test";
import { controlRows } from "#src/control-columns.ts";
import { pagedRawLines } from "#src/own-text.ts";
import { inputOf, workbook } from "./support.ts";

const HEADER = ["Control", "Implementation status", "Evidence quality", "Justification"];

describe("paged lines", () => {
  test("reads each row once, taking off the rows a chunk carries over", () => {
    const lines = pagedRawLines(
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
    expect(lines.map((line) => [line.page, line.text.split("\t")[0]])).toEqual([
      [1, "Annex"],
      [1, "Control"],
      [1, "ISM-0001"],
      [1, "ISM-0002"],
      [2, "ISM-0002"],
    ]);
  });
});

describe("control rows", () => {
  test("map each row after a header to its fields, in any layout, on the header's sheet", () => {
    const annex = workbook("annex.xlsx", [
      [1, [["Notes"], ["Status", "Owner"], HEADER, ["ism-0974", "Effective", "", "Why"]]],
      [2, [["ISM-0001", "Effective"]]],
    ]);
    const risks = workbook("other.xlsx", [
      [
        1,
        [
          ["Risk", "Status"],
          ["R-1", "Open"],
        ],
      ],
    ]);
    const input = inputOf(annex, risks);
    expect([annex, risks].flatMap((document) => controlRows(document, input))).toEqual([
      {
        path: "annex.xlsx",
        sheet: 1,
        writtenAs: "ism-0974",
        ismId: "ISM-0974",
        cells: {
          controlId: "ism-0974",
          title: "",
          status: "Effective",
          statement: "",
          evidence: "",
          quality: "",
          justification: "Why",
        },
        mapping: "proposed",
        mapped: new Set(["controlId", "status", "quality", "justification"]),
      },
    ]);
  });

  test("a sheet of plain numbers and no outcome is not a control sheet unless mapped", () => {
    const plain = workbook("plain.xlsx", [
      [
        1,
        [
          ["Control", "Topic"],
          ["1507", "Access"],
        ],
      ],
    ]);
    expect(controlRows(plain, inputOf(plain))).toEqual([]);
    const confirmed = {
      ...inputOf(plain),
      columnMappings: [{ path: "plain.xlsx", columns: { controlId: "Control", title: "Topic" } }],
    };
    expect(controlRows(plain, confirmed).map((row) => [row.ismId, row.mapping])).toEqual([
      ["ISM-1507", "confirmed"],
    ]);
  });
});
