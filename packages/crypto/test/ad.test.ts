import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { type ColumnContext, columnAssociatedData, wrapAssociatedData } from "#src/ad.ts";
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

describe("wrapAssociatedData", () => {
  const wrap = { engagementId: context.rowId, slot: "passphrase", formatVersion: 1 };

  test("encodes aa1-wrap|<engagement-id>|<slot>|<format-version> as UTF-8", () => {
    expect(new TextDecoder().decode(wrapAssociatedData(wrap))).toBe(
      `aa1-wrap|${context.rowId}|passphrase|1`,
    );
  });

  test.each([{ engagementId: "A|B" }, { slot: "" }, { slot: "a|b" }, { formatVersion: 0 }])(
    "an invalid part is a programmer error: %o",
    (change) => {
      expect(() => wrapAssociatedData({ ...wrap, ...change })).toThrow(TypeError);
    },
  );

  test("no wrap encodes to the same bytes as any column", () => {
    const part = fc.stringMatching(/^[a-z][a-z0-9_]{0,6}$/);
    const id = fc.stringMatching(/^[0-9a-z][0-9a-z-]{0,6}$/);
    const version = fc.integer({ min: 1, max: 99 });
    const columns = fc.record({ table: part, column: part, rowId: id, schemaVersion: version });
    const wraps = fc.record({ engagementId: id, slot: part, formatVersion: version });
    fc.assert(
      fc.property(columns, wraps, (column, wrapContext) => {
        expect(toHex(columnAssociatedData(column))).not.toBe(
          toHex(wrapAssociatedData(wrapContext)),
        );
      }),
      { numRuns: 2000 },
    );
  });
});
