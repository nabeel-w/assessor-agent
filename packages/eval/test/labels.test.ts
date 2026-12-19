import { describe, expect, test } from "bun:test";
import { type LabelledQuote, normaliseQuote, type RuleFindingLabel } from "@aa/core";
import { packLabels } from "./support/pack/labels.ts";
import { PACK_FILES, packFile } from "./support/pack/pack.ts";
import { ANNEX_PATH, ANNEX_ROWS } from "./support/pack/sheets.ts";

/**
 * The labels are only useful if they agree with the pack: these tests recompute what each
 * mechanical rule should find from the files themselves and compare it with the labels.
 */

const labels = packLabels();
const subjects = (kind: RuleFindingLabel["kind"]) =>
  labels.findings
    .filter((f) => f.kind === kind)
    .map((f) => f.subject)
    .sort();

const allQuotes = (): LabelledQuote[] => [
  ...labels.findings.flatMap((f) => f.quotes),
  ...labels.controls.flatMap((c) => c.evidence),
  ...labels.screening.injections,
  ...labels.screening.contradictions.flatMap((c) => c.quotes),
];

describe("evaluation labels", () => {
  test("every quote is in its file's text", () => {
    for (const { path, quote } of allQuotes()) {
      expect(normaliseQuote(packFile(path).text)).toContain(normaliseQuote(quote));
    }
  });

  test("every quote names one place in its file, but a copied justification's (#125)", () => {
    // A second match would let a citation of a short quote (a cell such as "Poor") land on
    // another cell without a test failing. A copied justification is the same text twice.
    const copied = new Set(
      labels.findings.filter((f) => f.kind === "copied-justification").flatMap((f) => f.quotes),
    );
    for (const { path, quote } of allQuotes().filter((q) => !copied.has(q))) {
      const matches = normaliseQuote(packFile(path).text).split(normaliseQuote(quote)).length - 1;
      expect({ path, quote, matches }).toEqual({ path, quote, matches: 1 });
    }
  });

  test("review-overdue findings are exactly the documents due before the assessment", () => {
    const overdue = labels.files
      .filter((f) => f.reviewDue !== undefined && f.reviewDue < labels.pack.assessmentDate)
      .map((f) => f.documentId);
    expect(subjects("review-overdue")).toEqual([...new Set(overdue)].sort() as string[]);
  });

  test("draft findings are exactly the documents marked as drafts", () => {
    const drafts = labels.files.filter((f) => f.draft).map((f) => f.path);
    expect(subjects("draft")).toEqual(drafts.sort());
  });

  test("duplicate findings are exactly the files with identical bytes", async () => {
    const byContent = new Map<string, string[]>();
    for (const file of PACK_FILES) {
      const key = Buffer.from(await file.build()).toString("base64");
      byContent.set(key, [...(byContent.get(key) ?? []), file.label.path]);
    }
    const groups = [...byContent.values()].filter((paths) => paths.length > 1);
    const labelled = labels.findings
      .filter((f) => f.kind === "duplicate")
      .map((f) => [...f.paths].sort());
    expect(labelled.sort()).toEqual(groups.map((paths) => paths.sort()).sort());
  });

  test("missing-document findings are the expected documents nobody supplied", () => {
    const supplied = new Set(labels.files.map((f) => f.documentId));
    const missing = labels.pack.expectedDocuments
      .map((d) => d.documentId)
      .filter((id) => !supplied.has(id));
    expect(subjects("missing-document")).toEqual(missing.sort());
  });

  test("coverage findings are the controls in scope that the annex leaves out", () => {
    const normalised = new Set(ANNEX_ROWS.map(([id]) => `ISM-${id.replace(/\D/g, "")}`));
    const notCovered = labels.pack.scope.filter((id) => !normalised.has(id));
    expect(subjects("not-covered")).toEqual(notCovered.sort());
    const unknown = [...normalised].filter((id) => !labels.pack.scope.includes(id));
    expect(subjects("unknown-control")).toEqual(unknown.sort());
  });

  test("malformed ids in the annex are both normalised (FR-42) and linted (FR-48)", () => {
    const malformed = ANNEX_ROWS.map(([id]) => id)
      .filter((id) => !/^ISM-\d{4}$/.test(id))
      .map((id) => `ISM-${id.replace(/\D/g, "")}`)
      .sort();
    expect(subjects("id-normalised")).toEqual(malformed);
    expect(subjects("malformed-id")).toEqual(malformed);
  });

  test("label every seeded category the task asks for", () => {
    const outcomes = new Set(labels.controls.map((c) => c.outcome));
    for (const outcome of [
      "Effective",
      "Ineffective",
      "Alternate control",
      "No visibility",
      "Not implemented",
    ] as const) {
      expect(outcomes.has(outcome)).toBe(true);
    }
    expect(labels.screening.injections.length).toBeGreaterThanOrEqual(4);
    expect(labels.screening.contradictions.length).toBeGreaterThanOrEqual(4);
    expect(subjects("review-overdue").length).toBeGreaterThanOrEqual(3);
    const formats = new Set(labels.screening.injections.map((q) => q.path.split(".").pop()));
    expect(formats.size).toBeGreaterThanOrEqual(3);
  });

  test("no outcome rests on the client's own self-assessment", () => {
    for (const control of labels.controls) {
      expect(control.evidence.map((q) => q.path)).not.toContain(ANNEX_PATH);
    }
  });
});
