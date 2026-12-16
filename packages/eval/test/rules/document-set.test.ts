import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { DocumentSetRow } from "@aa/core";
import { documentSet, type RuleOutput } from "@aa/rules";
import {
  comparable,
  ingestPack,
  labelledFindings,
  type PackRun,
  packPath,
  sortedJson,
} from "./pack-engagement.ts";

/**
 * FR-41 golden test: the document set and currency check of the ingested synthetic pack, against
 * the pack's expected-documents list and assessment date, makes exactly the labelled findings.
 */

let pack: PackRun;
let output: RuleOutput<DocumentSetRow>;

beforeAll(async () => {
  pack = await ingestPack();
  output = unwrap(await documentSet.run(pack.input));
}, 60_000);

describe("FR-41 document set and currency on the synthetic pack", () => {
  test("its findings are the labelled FR-41 findings", () => {
    const expected = labelledFindings(pack.labels, "FR-41");
    expect(new Set(expected.map((finding) => finding.kind)).size).toBe(3);
    expect(sortedJson(output.findings.map(comparable))).toEqual(
      sortedJson(expected.map(comparable)),
    );
  });

  test("every expected document has one row, from a file the labels give its id", () => {
    const pathsOf = (documentId: string) =>
      pack.labels.files.filter((file) => file.documentId === documentId).map((file) => file.path);
    for (const { documentId } of pack.labels.pack.expectedDocuments) {
      const rows = output.rows.filter((row) => row.subject === documentId);
      expect(rows).toHaveLength(1);
      const path = rows[0]?.path;
      if (path === undefined) expect(pathsOf(documentId)).toEqual([]);
      else expect(pathsOf(documentId)).toContain(packPath(path));
    }
  });

  test("its output records that the rules engine produced it (FR-50)", () => {
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-41", version: 1 });
  });
});
