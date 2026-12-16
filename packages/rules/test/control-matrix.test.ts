import { describe, expect, test } from "bun:test";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import { normaliseIsmId, proposeColumnMapping } from "#src/control-columns.ts";
import type { RuleDocument } from "#src/input.ts";
import { controlMatrix } from "#src/rules/control-matrix.ts";
import { document, inputOf } from "./support.ts";

const row = (...cells: string[]) => cells.join("\t");

/** A spreadsheet whose chunks are `pages`, each a list of chunks of rows, as ingest stores them. */
function sheet(path: string, pages: readonly (readonly string[])[]): RuleDocument {
  const texts = pages.flat();
  const pageOf = pages.flatMap((chunks, page) => chunks.map(() => page + 1));
  const base = document(path, texts, { mediaType: "text/csv" });
  return {
    ...base,
    chunks: base.chunks.map((chunk, i) => ({ ...chunk, page: pageOf[i], cellRange: "A1:C9" })),
  };
}

const HEADER = row("Control", "Topic", "Implementation status", "Implementation statement");

describe("control ids", () => {
  test("every way a sheet writes an id reads in ISM form", () => {
    for (const written of ["ISM-1507", "ism-1507", "ISM 1507", "ISM1507", "ISM–1507", " 1507 "]) {
      expect(normaliseIsmId(written)?.ismId).toBe("ISM-1507");
    }
    expect(normaliseIsmId("41")).toEqual({ ismId: "ISM-0041", prefixed: false });
    expect(normaliseIsmId("ism-0041")).toEqual({ ismId: "ISM-0041", prefixed: true });
  });

  test("anything else is not a control id", () => {
    for (const cell of ["", "Control", "R-01", "ISM-15070", "POL-004", "1.5", "ISO 27001"]) {
      expect(normaliseIsmId(cell)).toBeUndefined();
    }
  });

  test("any number up to 9999, written any of those ways, reads as itself", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9999 }),
        fc.constantFrom("ISM-", "ism-", "ISM ", "Ism", ""),
        (n, prefix) => {
          const id = `ISM-${String(n).padStart(4, "0")}`;
          expect(normaliseIsmId(`${prefix}${String(n).padStart(4, "0")}`)?.ismId).toBe(id);
          expect(normaliseIsmId(`${prefix}${n}`)?.ismId).toBe(id);
        },
      ),
    );
  });
});

describe("proposed column mapping", () => {
  test("the annex's own headers map to every field", () => {
    expect(
      proposeColumnMapping([
        "Control",
        "Topic",
        "Implementation status",
        "Implementation statement",
        "Evidence",
        "Evidence quality",
        "Justification",
      ]),
    ).toEqual({
      controlId: "Control",
      title: "Topic",
      status: "Implementation status",
      statement: "Implementation statement",
      evidence: "Evidence",
      quality: "Evidence quality",
      justification: "Justification",
    });
  });

  test("other layouts map by the words their headers use", () => {
    expect(
      proposeColumnMapping([
        "Ref",
        "ISM Control ID",
        "Control title",
        "Client statement of implementation",
        "Assessment outcome",
        "Evidence ref",
        "Notes",
      ]),
    ).toEqual({
      controlId: "ISM Control ID",
      title: "Control title",
      statement: "Client statement of implementation",
      status: "Assessment outcome",
      evidence: "Evidence ref",
    });
  });

  test("a plain ID column is not taken for control ids", () => {
    expect(proposeColumnMapping(["ID", "Asset", "Owner"]).controlId).toBeUndefined();
  });
});

describe("FR-42 client control matrix", () => {
  test("reads each control once across overlapping chunks, flagging ids it normalised", async () => {
    const annex = sheet("annex.csv", [
      [
        [HEADER, row("ISM-1507", "Privileged access", "Effective", "Approved by the owner.")].join(
          "\n",
        ),
        [
          row("ISM-1507", "Privileged access", "Effective", "Approved by the owner."),
          row("ism 0974", "MFA", "Effective", "All users use MFA."),
          row("41", "SSP", "Not implemented"),
        ].join("\n"),
      ],
    ]);
    const output = unwrap(await controlMatrix.run(inputOf(annex)));
    expect(output.rows).toEqual([
      {
        path: "annex.csv",
        ismId: "ISM-1507",
        writtenAs: "ISM-1507",
        mapping: "proposed",
        title: "Privileged access",
        status: "Effective",
        statement: "Approved by the owner.",
      },
      {
        path: "annex.csv",
        ismId: "ISM-0974",
        writtenAs: "ism 0974",
        mapping: "proposed",
        title: "MFA",
        status: "Effective",
        statement: "All users use MFA.",
      },
      {
        path: "annex.csv",
        ismId: "ISM-0041",
        writtenAs: "41",
        mapping: "proposed",
        title: "SSP",
        status: "Not implemented",
      },
    ]);
    expect(output.findings).toEqual([
      {
        ruleId: "FR-42",
        kind: "id-normalised",
        subject: "ISM-0974",
        paths: ["annex.csv"],
        quotes: [{ path: "annex.csv", quote: "ism 0974" }],
        detail: 'Written as "ism 0974"; normalises to ISM-0974.',
      },
      {
        ruleId: "FR-42",
        kind: "id-normalised",
        subject: "ISM-0041",
        paths: ["annex.csv"],
        quotes: [{ path: "annex.csv", quote: "41" }],
        detail: 'Written as "41"; normalises to ISM-0041.',
      },
    ]);
    expect(output.table.headers[0]).toBe("Control");
  });

  test("reads every sheet of a workbook with its own header row", async () => {
    const book = sheet("controls.xlsx", [
      [["Cover", "Prepared for the assessor"].join("\n")],
      [["Gaps", row("Control ID", "Outcome"), row("ISM-0430", "Effective")].join("\n")],
      [[row("ISM control", "Status"), row("ISM-1511", "Implemented")].join("\n")],
    ]);
    const output = unwrap(await controlMatrix.run(inputOf(book)));
    expect(output.rows.map((r) => [r.ismId, r.status])).toEqual([
      ["ISM-0430", "Effective"],
      ["ISM-1511", "Implemented"],
    ]);
  });

  test("skips sheets and prose that are not control matrices", async () => {
    const assets = sheet("assets.csv", [[[row("ID", "Asset"), row("1", "web-01")].join("\n")]]);
    const unprefixed = sheet("plain.csv", [
      [[row("Control", "Topic"), row("1507", "x")].join("\n")],
    ]);
    const prose = document("policy.md", [
      [HEADER, row("ISM-1507", "Privileged access")].join("\n"),
    ]);
    const output = unwrap(await controlMatrix.run(inputOf(assets, unprefixed, prose)));
    expect(output.rows).toEqual([]);
    expect(output.findings).toEqual([]);
  });

  test("reads with the mapping the assessor confirmed, even unprefixed ids", async () => {
    const plain = sheet("plain.csv", [
      [[row("Ref", "Control", "What we do"), row("R1", "1507", "Approve requests")].join("\n")],
    ]);
    const columnMappings = [
      { path: "plain.csv", columns: { controlId: "Control", statement: "What we do" } },
    ];
    const output = unwrap(await controlMatrix.run({ ...inputOf(plain), columnMappings }));
    expect(output.rows).toEqual([
      {
        path: "plain.csv",
        ismId: "ISM-1507",
        writtenAs: "1507",
        mapping: "confirmed",
        statement: "Approve requests",
      },
    ]);
  });

  test("records that the rules engine produced it (FR-50)", () => {
    expect(controlMatrix.engine).toEqual({ kind: "rules", ruleId: "FR-42", version: 1 });
  });
});
