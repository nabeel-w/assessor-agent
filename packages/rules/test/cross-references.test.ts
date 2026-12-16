import { describe, expect, test } from "bun:test";
import { unwrap } from "@aa/store/testing";
import type { PagedLine } from "#src/own-text.ts";
import { referencesIn, sectionOf, sentencesOf } from "#src/references.ts";
import { crossReferences } from "#src/rules/cross-references.ts";
import { document, frontPage, inputOf } from "./support.ts";

const lines = (...texts: string[]): PagedLine[] => texts.map((text) => ({ page: 1, text }));

const PATCH_POLICY = [
  frontPage("Patch Management Policy", { "Document ID": "POL-004", Status: "Approved" }),
  "## 1 Purpose",
  "This policy sets the timeframes for applying security patches.",
  "## 3.1 Assessment",
  "Security patches are assessed within one business day of release.",
  "## 3.2 Internet-facing services",
  "Patches for internet-facing services are applied within two weeks of release.",
  "## 4 Exceptions",
  "Exceptions are approved by the System Owner.",
].join("\n");

const run = async (...documents: Parameters<typeof inputOf>) =>
  unwrap(await crossReferences.run(inputOf(...documents)));

describe("finding references", () => {
  test("reads a reference by id however the sentence places it", () => {
    const cases: [string, string, string][] = [
      ["Patching follows the Patch Management Policy (POL-004), section 3.2.", "POL-004", "3.2"],
      ["See POL-004 s. 3 for timeframes.", "POL-004", "3"],
      ["Restores are tested as section 4 of the Backup Policy (POL-005) says.", "POL-005", "4"],
      ["Keys are rotated (STD-010 Section 2.1.3).", "STD-010", "2.1.3"],
      ["Logs are kept, per POL-006 §5.", "POL-006", "5"],
    ];
    for (const [sentence, documentId, section] of cases) {
      expect(referencesIn(sentence).references).toEqual([{ sentence, documentId, section }]);
    }
  });

  test("takes the reference out of the claim it checks", () => {
    expect(
      referencesIn(
        "Removable media is described in the Acceptable Use Policy (POL-003), section 2.",
      ).claim,
    ).toBe("Removable media is described in  .");
  });

  test("a document named without a section, or a bare number, is no reference", () => {
    for (const sentence of ["The policy (POL-004) is approved.", "See section 3 above."]) {
      expect(referencesIn(sentence).references).toEqual([]);
    }
  });

  test("splits spreadsheet cells and sentences, keeping section numbers whole", () => {
    expect(sentencesOf("ISM-1690\tPatches follow POL-004, section 3.2. Exceptions apply.")).toEqual(
      ["ISM-1690", "Patches follow POL-004, section 3.2.", "Exceptions apply."],
    );
  });
});

describe("sections", () => {
  const policy = lines(...PATCH_POLICY.split("\n"));

  test("a headed section runs to the next heading outside it", () => {
    expect(sectionOf(policy, "3.2")).toEqual({
      number: "3.2",
      title: "Internet-facing services",
      lines: ["Patches for internet-facing services are applied within two weeks of release."],
    });
  });

  test("a section headed only by its subsections holds them all", () => {
    expect(sectionOf(policy, "3")?.lines).toEqual([
      "## 3.1 Assessment",
      "Security patches are assessed within one business day of release.",
      "## 3.2 Internet-facing services",
      "Patches for internet-facing services are applied within two weeks of release.",
    ]);
  });

  test("numbered steps and quantities are not headings", () => {
    const steps = lines("1. Raise a ticket.", "7 days are allowed for review.", "2 Approval");
    expect(sectionOf(steps, "1")).toBeUndefined();
    expect(sectionOf(steps, "7")).toBeUndefined();
    expect(sectionOf(steps, "2")?.title).toBe("Approval");
  });
});

describe("FR-44 cross-references", () => {
  const policy = document("policies/patch.md", [PATCH_POLICY]);

  test("resolves each reference, flagging the missing and the unsupported", async () => {
    const plan = document("plans/ssp.docx", [
      [
        "Patching follows the Patch Management Policy (POL-004), section 3.2.",
        "Emergency patches follow the Patch Management Policy (POL-004), section 7.1.",
        "Removable media is controlled under the Patch Management Policy (POL-004), section 4.",
        "Incidents are handled under the Incident Response Plan (IRP-001), section 2.",
        "See POL-004 section 1.",
      ].join("\n"),
    ]);
    const output = await run(plan, policy);
    expect(output.rows.map((row) => [row.documentId, row.section, row.status])).toEqual([
      ["POL-004", "3.2", "supported"],
      ["POL-004", "7.1", "section-missing"],
      ["POL-004", "4", "unsupported"],
      ["IRP-001", "2", "document-missing"],
      ["POL-004", "1", "no-claim"],
    ]);
    expect(output.rows[0]).toMatchObject({
      targetPath: "policies/patch.md",
      sectionTitle: "Internet-facing services",
      sectionText: "Patches for internet-facing services are applied within two weeks of release.",
    });
    expect(output.findings).toEqual([
      {
        ruleId: "FR-44",
        kind: "reference-missing",
        subject: "POL-004 section 7.1",
        paths: ["plans/ssp.docx", "policies/patch.md"],
        quotes: [
          {
            path: "plans/ssp.docx",
            quote: "Emergency patches follow the Patch Management Policy (POL-004), section 7.1.",
          },
        ],
        detail: "POL-004 has no section 7.1.",
      },
      {
        ruleId: "FR-44",
        kind: "reference-unsupported",
        subject: "POL-004 section 4",
        paths: ["plans/ssp.docx", "policies/patch.md"],
        quotes: [
          {
            path: "plans/ssp.docx",
            quote:
              "Removable media is controlled under the Patch Management Policy (POL-004), section 4.",
          },
          { path: "policies/patch.md", quote: "Exceptions are approved by the System Owner." },
        ],
        detail:
          'Section 4 of POL-004 ("Exceptions") does not speak to what the sentence says it covers.',
      },
      {
        ruleId: "FR-44",
        kind: "reference-missing",
        subject: "IRP-001 section 2",
        paths: ["plans/ssp.docx"],
        quotes: [
          {
            path: "plans/ssp.docx",
            quote: "Incidents are handled under the Incident Response Plan (IRP-001), section 2.",
          },
        ],
        detail: "IRP-001, which the sentence cites, was not supplied.",
      },
    ]);
  });

  test("a sentence repeated by overlapping chunks is one reference", async () => {
    const sentence = "Patching follows the Patch Management Policy (POL-004), section 3.2.";
    const plan = document("plans/ssp.docx", [`Intro\n${sentence}`, `${sentence}\nMore`]);
    expect((await run(plan, policy)).rows).toHaveLength(1);
  });

  test("follows references in a control spreadsheet's statements", async () => {
    const annex = document("annex.csv", [
      "ISM-1690\tPatches for internet-facing services follow POL-004, section 3.2.",
    ]);
    const output = await run(annex, policy);
    expect(output.rows.map((row) => row.status)).toEqual(["supported"]);
    expect(output.findings).toEqual([]);
  });

  test("records that the rules engine produced it (FR-50)", () => {
    expect(crossReferences.engine).toEqual({ kind: "rules", ruleId: "FR-44", version: 1 });
  });
});
