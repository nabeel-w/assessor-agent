import { describe, expect, test } from "bun:test";
import { DocumentSetRow, RuleFinding } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import type { RuleDocument } from "#src/input.ts";
import { type DocumentSetInput, documentSet } from "#src/rules/document-set.ts";
import { document, frontPage, inputOf } from "./support.ts";

const CONFIG: DocumentSetInput = {
  assessmentDate: "2026-11-30",
  expectedDocuments: [
    { documentId: "SSP-001", title: "System Security Plan" },
    { documentId: "IRP-001", title: "Incident Response Plan" },
    { documentId: "POL-002", title: "Access Control Policy" },
  ],
};

const policy = (id: string, approved: string, due: string, title = "Access Control Policy") =>
  frontPage(title, {
    "Document ID": id,
    Version: "1.0",
    Status: "Approved",
    Approved: approved,
    "Next review due": due,
  });

const SSP = policy("SSP-001", "2026-07-01", "2027-07-01", "System Security Plan");

const run = async (config: DocumentSetInput, ...documents: RuleDocument[]) =>
  unwrap(await documentSet.run({ ...inputOf(...documents), documentSet: config }));

describe("FR-41 document set and currency", () => {
  test("an expected document no file states is missing", async () => {
    const output = await run(CONFIG, document("plans/ssp.docx", [SSP]));
    const missing = output.findings.filter((finding) => finding.kind === "missing-document");
    expect(missing.map((finding) => [finding.subject, finding.paths])).toEqual([
      ["IRP-001", []],
      ["POL-002", []],
    ]);
    expect(output.rows.find((row) => row.subject === "IRP-001")).toEqual({
      item: "document",
      subject: "IRP-001",
      title: "Incident Response Plan",
      expected: true,
      state: "missing",
    });
  });

  test("a file with no document id is found by its title", async () => {
    const plan = frontPage("Incident response", {
      Subject: "Incident Response Plan",
      Status: "Approved",
    });
    const output = await run(
      {
        ...CONFIG,
        expectedDocuments: [{ documentId: "IRP-001", title: "incident response plan" }],
      },
      document("plans/irp.md", [plan]),
    );
    expect(output.findings).toEqual([]);
    expect(output.rows[0]).toMatchObject({ subject: "IRP-001", path: "plans/irp.md" });
  });

  test("a review due before the assessment date is overdue, quoting its line", async () => {
    const output = await run(
      CONFIG,
      document("plans/ssp.docx", [SSP]),
      document("policies/access.docx", [policy("POL-002", "2024-06-10", "2025-06-10")]),
      document("policies/crypto.md", [policy("POL-007", "2025-11-30", "2026-11-30", "Crypto")]),
    );
    const overdue = output.findings.filter((finding) => finding.kind === "review-overdue");
    expect(overdue).toEqual([
      {
        ruleId: "FR-41",
        kind: "review-overdue",
        subject: "POL-002",
        paths: ["policies/access.docx"],
        quotes: [{ path: "policies/access.docx", quote: "Next review due: 2025-06-10" }],
        detail: "The next review was due on 2025-06-10, before the assessment date (2026-11-30).",
      },
    ]);
    const states = output.rows.map((row) => [row.subject, row.expected, row.state]);
    expect(states).toContainEqual(["POL-007", false, "current"]);
  });

  test("the copy in force is the latest approval; an older copy is not overdue", async () => {
    const output = await run(
      CONFIG,
      document("plans/ssp.docx", [SSP]),
      document("policies/old/access.docx", [policy("POL-002", "2024-06-10", "2025-06-10")]),
      document("policies/access-2026.docx", [policy("POL-002", "2026-06-10", "2027-06-10")]),
    );
    expect(output.findings.map((finding) => finding.kind)).toEqual(["missing-document"]);
    expect(output.rows.find((row) => row.subject === "POL-002")?.path).toBe(
      "policies/access-2026.docx",
    );
  });

  test("a draft is listed as a draft, never as overdue", async () => {
    const draft = frontPage("Access Control Policy", {
      "Document ID": "POL-002",
      Status: "DRAFT - not approved",
      "Next review due": "2020-01-01",
    });
    const output = await run(CONFIG, document("p.docx", [draft]), document("s.docx", [SSP]));
    expect(output.rows.find((row) => row.subject === "POL-002")?.state).toBe("draft");
    expect(output.findings.filter((finding) => finding.kind === "review-overdue")).toEqual([]);
  });

  test("a certificate that expired before the assessment date is flagged", async () => {
    const inventory = [
      "Certificates",
      "Certificate\tIssuer\tExpires\tOwner",
      "portal.example\tExample CA\t2027-04-30\tOps",
      "reports.example\tExample CA\t2026-10-14\tOps",
      "reports.example\tExample CA\t2026-10-14\tOps",
      "\tExample CA\t2020-01-01\tOps",
      "Notes",
      "old.example\tExample CA\t2020-01-01\tOps",
    ].join("\n");
    const output = await run(
      { ...CONFIG, expectedDocuments: [] },
      document("registers/certs.csv", [inventory]),
    );
    expect(output.findings).toEqual([
      {
        ruleId: "FR-41",
        kind: "certificate-expired",
        subject: "reports.example",
        paths: ["registers/certs.csv"],
        quotes: [{ path: "registers/certs.csv", quote: "reports.example" }],
        detail: "The certificate expired on 2026-10-14, before the assessment date (2026-11-30).",
      },
    ]);
    expect(output.rows.map((row) => [row.item, row.subject, row.state])).toEqual([
      ["certificate", "portal.example", "current"],
      ["certificate", "reports.example", "expired"],
    ]);
  });

  test("without its configuration the rule is skipped, not guessed", async () => {
    const output = unwrap(await documentSet.run(inputOf(document("a.txt", [SSP]))));
    expect(output).toMatchObject({ skippedFor: "documentSet", rows: [], findings: [] });
  });

  test("rows and findings fit their schemas; every expected id gets one row", async () => {
    const ids = fc.uniqueArray(fc.integer({ min: 1, max: 9 }), { minLength: 1, maxLength: 6 });
    const due = fc.constantFrom("2025-01-01", "2026-11-29", "2026-11-30", "2027-01-01");
    await fc.assert(
      fc.asyncProperty(
        ids,
        fc.array(fc.tuple(fc.integer({ min: 1, max: 9 }), due)),
        async (expected, files) => {
          const config: DocumentSetInput = {
            assessmentDate: "2026-11-30",
            expectedDocuments: expected.map((n) => ({ documentId: `POL-00${n}`, title: "" })),
          };
          const documents = files.map(([n, date], i) =>
            document(`p/${i}.md`, [policy(`POL-00${n}`, "2024-01-01", date)]),
          );
          const output = await run(config, ...documents);
          for (const row of output.rows) DocumentSetRow.parse(row);
          for (const finding of output.findings) RuleFinding.parse(finding);
          const subjects = output.rows.map((row) => row.subject);
          expect(new Set(subjects).size).toBe(subjects.length);
          for (const { documentId } of config.expectedDocuments)
            expect(subjects).toContain(documentId);
          const overdue = output.rows.filter((row) => row.state === "review-overdue");
          expect(overdue.every((row) => (row.due ?? "") < "2026-11-30")).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
