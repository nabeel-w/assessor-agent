import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { type ColumnContext, columnAssociatedData } from "#src/ad.ts";
import { toHex } from "./support/bytes.ts";

const context: ColumnContext = {
  table: "evidence_file",
  column: "original_path",
  rowId: "019b2c4e-8a10-7c3d-9e2f-0123456789ab",
  schemaVersion: 3,
};

describe("columnAssociatedData", () => {
  test("encodes aa1|<table>|<column>|<row-id>|<schema-version> as UTF-8", () => {
    expect(new TextDecoder().decode(columnAssociatedData(context))).toBe(
      "aa1|evidence_file|original_path|019b2c4e-8a10-7c3d-9e2f-0123456789ab|3",
    );
  });

  test.each([
    { table: "" },
    { table: "Evidence" },
    { table: "a|b" },
    { column: "path/x" },
    { column: "9col" },
    { rowId: "" },
    { rowId: "019B2C4E" },
    { rowId: "1|2" },
    { schemaVersion: 0 },
    { schemaVersion: 1.5 },
    { schemaVersion: Number.NaN },
  ])("an invalid part is a programmer error: %o", (change) => {
    expect(() => columnAssociatedData({ ...context, ...change })).toThrow(TypeError);
  });

  test("different contexts never encode to the same bytes", () => {
    const part = fc.stringMatching(/^[a-z][a-z0-9_]{0,6}$/);
    const contexts = fc.record({
      table: part,
      column: part,
      rowId: fc.stringMatching(/^[0-9a-z][0-9a-z-]{0,6}$/),
      schemaVersion: fc.integer({ min: 1, max: 99 }),
    });
    fc.assert(
      fc.property(contexts, contexts, (a, b) => {
        fc.pre(JSON.stringify(a) !== JSON.stringify(b));
        expect(toHex(columnAssociatedData(a))).not.toBe(toHex(columnAssociatedData(b)));
      }),
      { numRuns: 2000 },
    );
  });
});
