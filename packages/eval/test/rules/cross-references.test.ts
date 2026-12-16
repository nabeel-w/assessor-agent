import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import type { CrossReferenceRow } from "@aa/core";
import { crossReferences, ownLines, type RuleOutput } from "@aa/rules";
import { expectLabelledFindings } from "./golden.ts";
import { ingestPack, type PackRun, packPath } from "./pack-engagement.ts";

/**
 * FR-44 golden test: every "see document X, section Y" in the ingested synthetic pack, followed
 * to its section. Its findings are exactly the labelled FR-44 findings, and a reference that
 * resolves quotes the text its section really holds.
 */

let pack: PackRun;
let references: RuleOutput<CrossReferenceRow>;

beforeAll(async () => {
  pack = await ingestPack();
  references = unwrap(await crossReferences.run(pack.input));
}, 60_000);

describe("FR-44 cross-references on the synthetic pack", () => {
  test("its findings are the labelled FR-44 findings", () => {
    expectLabelledFindings(pack, references);
  });

  test("the system security plan's sound reference resolves, quoting the policy", () => {
    const row = references.rows.find((r) => r.documentId === "POL-004" && r.section === "3.2");
    expect(
      row && { ...row, path: packPath(row.path), targetPath: packPath(row.targetPath ?? "") },
    ).toEqual({
      path: "plans/system-security-plan.docx",
      quote: "Patching follows the Patch Management Policy (POL-004), section 3.2.",
      documentId: "POL-004",
      section: "3.2",
      status: "supported",
      targetPath: "policies/patch-management-policy.md",
      sectionTitle: "Internet-facing services",
      sectionText:
        "Patches for vulnerabilities in internet-facing services are applied within two weeks of release, or within 48 hours when a working exploit exists.",
    });
  });

  test("every quote is the exact text of its file", () => {
    const linesOf = new Map(
      pack.input.documents.map((d) => [d.file.originalPath, ownLines(d).join("\n")]),
    );
    for (const row of references.rows) expect(linesOf.get(row.path)).toContain(row.quote);
    for (const quote of references.findings.flatMap((finding) => finding.quotes)) {
      expect(linesOf.get(quote.path)).toContain(quote.quote);
    }
  });

  test("its output records that the rules engine produced it (FR-50)", () => {
    expect(references.engine).toEqual({ kind: "rules", ruleId: "FR-44", version: 1 });
  });
});
