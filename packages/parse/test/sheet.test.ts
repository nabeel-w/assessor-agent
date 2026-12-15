import { describe, expect, test } from "bun:test";
import type { Cell } from "hucre";
import { cellText } from "#src/sheet/cell-text.ts";
import { csvRecords } from "#src/sheet/csv-records.ts";
import { rowSegment } from "#src/sheet/row-segment.ts";

const records = (text: string) => [...csvRecords(text)];

describe("csvRecords", () => {
  test("reads quoted fields, doubled quotes and line breaks inside quotes", () => {
    expect(records('a,"b ""c"", d"\r\n"x\r\ny",z')).toEqual([
      { fields: ["a", 'b "c", d'], lineStart: 1, lineEnd: 1 },
      { fields: ["x\ny", "z"], lineStart: 2, lineEnd: 3 },
    ]);
  });

  test("is lenient: a quote mid-field is text, text after a closing quote is kept", () => {
    expect(records('a"b,"c"d')).toEqual([{ fields: ['a"b', "cd"], lineStart: 1, lineEnd: 1 }]);
  });

  test("an unclosed quote runs to the end; a trailing comma adds an empty field", () => {
    expect(records('"open\nstill')).toEqual([
      { fields: ["open\nstill"], lineStart: 1, lineEnd: 2 },
    ]);
    expect(records("a,")).toEqual([{ fields: ["a", ""], lineStart: 1, lineEnd: 1 }]);
    expect(records('""')).toEqual([{ fields: [""], lineStart: 1, lineEnd: 1 }]);
  });

  test("blank lines are empty records; a final line break adds none", () => {
    expect(records("a\n\nb\n")).toEqual([
      { fields: ["a"], lineStart: 1, lineEnd: 1 },
      { fields: [""], lineStart: 2, lineEnd: 2 },
      { fields: ["b"], lineStart: 3, lineEnd: 3 },
    ]);
    expect(records("")).toEqual([]);
  });
});

describe("rowSegment", () => {
  test("spans the first to the last cell with text, keeping gaps as empty fields", () => {
    const cells = [
      { col: 0, text: "" },
      { col: 1, text: "b" },
      { col: 3, text: "d" },
    ];
    expect(rowSegment(4, cells)).toEqual({ text: "b\t\td", cellRange: "B5:D5" });
    expect(rowSegment(0, [{ col: 2, text: "c" }])).toEqual({ text: "c", cellRange: "C1" });
    expect(rowSegment(0, [{ col: 0, text: "" }])).toBeUndefined();
  });

  test("leaves out a range beyond Excel's grid", () => {
    expect(rowSegment(0, [{ col: 16_384, text: "x" }])).toEqual({ text: "x" });
    expect(rowSegment(1_048_576, [{ col: 0, text: "x" }])).toEqual({ text: "x" });
    expect(rowSegment(1_048_575, [{ col: 16_383, text: "x" }])).toEqual({
      text: "x",
      cellRange: "XFD1048576",
    });
  });
});

describe("cellText", () => {
  const cell = (fields: Partial<Cell>): Cell => ({ value: null, type: "empty", ...fields });

  test("formats values as a reader sees them", () => {
    expect(cellText(cell({ value: true, type: "boolean" }))).toBe("TRUE");
    expect(cellText(cell({ value: 1.5, type: "number" }))).toBe("1.5");
    expect(cellText(cell({ value: new Date(Date.UTC(2025, 0, 2)), type: "date" }))).toBe(
      "2025-01-02",
    );
    expect(cellText(cell({ value: new Date(Date.UTC(2025, 0, 2, 9, 30)), type: "date" }))).toBe(
      "2025-01-02T09:30:00.000Z",
    );
    expect(cellText(cell({ value: new Date(Number.NaN), type: "date" }))).toBe("");
    expect(cellText(cell({}))).toBe("");
  });

  test("a formula shows its cached result and is never evaluated", () => {
    expect(cellText(cell({ formula: "SUM(A1:A2)", formulaResult: 3, type: "formula" }))).toBe("3");
    expect(cellText(cell({ formula: "NOW()", value: "stale", type: "formula" }))).toBe("stale");
  });
});
