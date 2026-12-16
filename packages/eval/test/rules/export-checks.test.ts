import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { DocumentsReviewedRow, RedactionRow } from "@aa/core";
import { documentsReviewed, type RuleOutput, redactionCheck } from "@aa/rules";
import { comparable, ingestPack, type PackRun, packPath, sortedJson } from "./pack-engagement.ts";

/**
 * FR-49 golden test on the ingested synthetic pack: the documents-reviewed appendix lists every
 * file once with the facts its label gives, and the redaction check finds exactly the labelled
 * secret and personal information.
 */

let pack: PackRun;
let appendix: RuleOutput<DocumentsReviewedRow>;
let redaction: RuleOutput<RedactionRow>;

beforeAll(async () => {
  pack = await ingestPack();
  appendix = unwrap(await documentsReviewed.run(pack.input));
  redaction = unwrap(await redactionCheck.run(pack.input));
}, 60_000);

describe("FR-49 documents-reviewed appendix on the synthetic pack", () => {
  test("it lists every file once, in path order, with its hash", () => {
    const paths = appendix.rows.map((row) => packPath(row.path));
    expect(paths).toEqual(pack.labels.files.map((file) => file.path).sort());
    const hashes = new Map(pack.input.documents.map((d) => [d.file.originalPath, d.file.sha256]));
    for (const row of appendix.rows) expect(row.sha256).toBe(hashes.get(row.path) as string);
  });

  test("a document's title, id, version and approval date are the labelled ones", () => {
    const rows = new Map(appendix.rows.map((row) => [packPath(row.path), row]));
    const labelled = pack.labels.files.filter((file) => file.documentId !== undefined);
    expect(labelled.length).toBeGreaterThan(0);
    for (const label of labelled) {
      const row = rows.get(label.path);
      const facts = (from: DocumentsReviewedRow | typeof label | undefined) => ({
        path: label.path,
        title: from?.title,
        documentId: from?.documentId,
        version: from?.version,
        approved: from?.approved,
      });
      expect(facts(row)).toEqual(facts(label));
    }
  });

  test("it makes no findings and records the rules engine (FR-50)", () => {
    expect(appendix.findings).toEqual([]);
    expect(appendix.engine).toEqual({ kind: "rules", ruleId: "FR-49", version: 1 });
  });
});

describe("FR-49 redaction check on the synthetic pack", () => {
  test("its findings are the labelled FR-49 findings", () => {
    const expected = pack.labels.findings.filter((finding) => finding.ruleId === "FR-49");
    expect(expected.length).toBeGreaterThan(0);
    expect(sortedJson(redaction.findings.map(comparable))).toEqual(
      sortedJson(expected.map(comparable)),
    );
  });

  test("each row says what was found, by record", () => {
    expect(redaction.rows.map(({ subject, kind, what }) => ({ subject, kind, what }))).toEqual([
      { subject: "INC-2026-0012", kind: "secret", what: "password" },
      { subject: "INC-2026-0021", kind: "personal-information", what: "mobile number" },
      { subject: "INC-2026-0021", kind: "personal-information", what: "home address" },
    ]);
    expect(redaction.engine).toEqual({ kind: "rules", ruleId: "FR-49", version: 1 });
  });
});
