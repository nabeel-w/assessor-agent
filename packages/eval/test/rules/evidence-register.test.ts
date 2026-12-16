import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { EvidenceRegisterRow, FileLabel, RuleFinding, RuleFindingLabel } from "@aa/core";
import { evidenceRegister, type RuleOutput } from "@aa/rules";
import { ingestPack, type PackRun, packPath } from "./pack-engagement.ts";

/**
 * FR-40 golden test: the evidence register of the ingested synthetic pack matches the pack's
 * labels. Its findings are exactly the labelled FR-40 findings, and every file's row states what
 * the file label says its front page states.
 */

let pack: PackRun;
let register: RuleOutput<EvidenceRegisterRow>;

beforeAll(async () => {
  pack = await ingestPack();
  register = unwrap(await evidenceRegister.run(pack.input));
}, 60_000);

/** A finding as the labels compare it: pack paths, no free-text detail. */
const comparable = (finding: RuleFinding | RuleFindingLabel) => ({
  ruleId: finding.ruleId,
  kind: finding.kind,
  subject: packPath(finding.subject),
  paths: finding.paths.map(packPath),
  quotes: finding.quotes.map((quote) => ({ path: packPath(quote.path), quote: quote.quote })),
});

const sortedJson = (items: readonly unknown[]) => items.map((item) => JSON.stringify(item)).sort();

describe("FR-40 evidence register on the synthetic pack", () => {
  test("its findings are the labelled FR-40 findings", () => {
    const expected = pack.labels.findings.filter((finding) => finding.ruleId === "FR-40");
    expect(expected.length).toBeGreaterThan(0);
    expect(sortedJson(register.findings.map(comparable))).toEqual(
      sortedJson(expected.map(comparable)),
    );
  });

  test("it lists every file once", () => {
    expect(register.rows.map((row) => packPath(row.path)).sort()).toEqual(
      pack.labels.files.map((file) => file.path).sort(),
    );
  });

  test("each row's front-page facts and draft flag match the file's label", () => {
    const rows = new Map(register.rows.map((row) => [packPath(row.path), row]));
    const facts = (row: EvidenceRegisterRow | FileLabel) => ({
      kind: row.kind,
      title: row.title,
      documentId: row.documentId,
      version: row.version,
      approved: row.approved,
      reviewDue: row.reviewDue,
      draft: row.draft,
    });
    for (const label of pack.labels.files) {
      const row = rows.get(label.path);
      if (row === undefined) throw new Error(`no row for ${label.path}`);
      if (label.documentId !== undefined) {
        expect({ path: label.path, ...facts(row) }).toEqual({ path: label.path, ...facts(label) });
      }
      expect({ path: label.path, draft: row.draft }).toEqual({
        path: label.path,
        draft: label.draft,
      });
    }
  });

  test("a title or kind it does give, for any file, is the labelled one", () => {
    const labels = new Map(pack.labels.files.map((file) => [file.path, file]));
    const titled = register.rows.filter((row) => row.title !== undefined);
    expect(titled.filter((row) => row.documentId === undefined).length).toBeGreaterThan(0);
    for (const row of register.rows) {
      const label = labels.get(packPath(row.path));
      const fact = (value: string | undefined) => ({ path: row.path, value });
      if (row.title !== undefined) expect(fact(row.title)).toEqual(fact(label?.title));
      if (row.kind !== undefined) expect(fact(row.kind)).toEqual(fact(label?.kind));
    }
  });

  test("its output records that the rules engine produced it (FR-50)", () => {
    expect(register.engine).toEqual({ kind: "rules", ruleId: "FR-40", version: 1 });
  });
});
