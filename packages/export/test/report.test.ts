import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { type DocumentsReviewedRow, ScopeMarkId } from "@aa/core";
import fc from "fast-check";
import { unzipSync } from "fflate";
import {
  type DecidedControls,
  DRAFT_NOTE,
  loadDecidedControls,
  reportDocx,
  reportDraft,
  reportMarkdown,
} from "#src/index.ts";
import { CANARY, decidedEngagement, EXPORTED_AT, source } from "./matrix-support.ts";

/** The synthetic engagement's report draft in Markdown, its engagement id written `<engagement>`. */
const GOLDEN = join(import.meta.dir, "golden", "report-draft.md");

const APPENDIX: DocumentsReviewedRow[] = [
  {
    path: `policies/${CANARY}-patching.pdf`,
    title: "Synthetic Patching Policy",
    documentId: "POL-007",
    version: "3.1",
    approved: "2026-11-02",
    label: "OS",
    sha256: "a".repeat(64),
    readable: true,
  },
  { path: "exports/firewall.xlsx", label: "P", sha256: "b".repeat(64), readable: true },
];

/** The synthetic engagement's decided controls, with one control marked out of scope. */
async function decided(): Promise<DecidedControls> {
  const engagement = await decidedEngagement();
  const loaded = unwrap(await loadDecidedControls(engagement.store, source));
  unwrap(await engagement.store.close());
  const mark = {
    id: ScopeMarkId.generate(),
    ismId: "ISM-9008",
    inScope: false,
    reason: "Synthetic: no wireless network | in the boundary.",
  };
  return { ...loaded, outOfScope: [mark] };
}

const draftOf = (rows: DecidedControls, documentsReviewed = APPENDIX) =>
  reportDraft({ decided: rows, documentsReviewed, at: EXPORTED_AT });

/** The parts of a DOCX, by path, as text. */
const partsOf = (bytes: Uint8Array): Record<string, string> =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([path, part]) => [path, new TextDecoder().decode(part)]),
  );

/** Any text, and text made of what breaks Markdown tables and XML. */
const TEXT = fc.oneof(
  fc.string({ unit: "binary", maxLength: 80 }),
  fc.string({ unit: fc.constantFrom("\u0000", "\ud800", "\\", "|", "\n", "<", "&", "a") }),
);

describe("the report draft (P6-T2, FR-33, FR-49, principle P4)", () => {
  test("the Markdown reads as the golden draft", async () => {
    const rows = await decided();
    const markdown = reportMarkdown(draftOf(rows)).replaceAll(rows.engagementId, "<engagement>");
    expect(markdown).toBe(await Bun.file(GOLDEN).text());
  });

  test("has every section of the PRD, each marked as a draft", async () => {
    const draft = draftOf(await decided());
    expect(draft.sections.map((section) => section.title)).toEqual([
      "System overview",
      "Assessment boundary",
      "Strengths",
      "Weaknesses",
      "Limitations",
      "Recommendations",
      "Appendix A: Documents reviewed",
    ]);
    for (const section of draft.sections) {
      expect(section.blocks[0]).toEqual({ kind: "note", text: DRAFT_NOTE });
    }
    expect(draft.notice).toStartWith("DRAFT");
  });

  test("holds no unreviewed content: no proposal's outcome or justification", async () => {
    const markdown = reportMarkdown(draftOf(await decided()));
    expect(markdown).toContain("the model's justification for ISM-9001");
    for (const ismId of ["ISM-9002", "ISM-9003", "ISM-9007"]) {
      expect(markdown).not.toContain(`the model's justification for ${ismId}`);
    }
    expect(markdown).not.toContain("| ISM-9003 |");
    expect(markdown).toContain("1 control in scope (ISM-9003).");
    expect(markdown).not.toContain("First thought");
  });

  test("is marked at the highest classification of its inputs (SR-12)", async () => {
    const rows = await decided();
    expect(draftOf(rows).marking).toBe("PROTECTED");
    expect(draftOf({ ...rows, label: "OS" }, []).marking).toBe("OFFICIAL: Sensitive");
  });

  test("the DOCX holds the same text, the marking in its header and footer", async () => {
    const draft = draftOf(await decided());
    const parts = partsOf(unwrap(await reportDocx(draft)));
    const body = parts["word/document.xml"] ?? "";
    expect(body).toContain("IRAP assessment report: draft sections");
    expect(body).toContain("1. System overview");
    expect(body).toContain("7. Appendix A: Documents reviewed");
    expect(body).toContain("Synthetic Patching Policy");
    expect(body).toContain("<w:tblHeader/>");
    expect(body).not.toContain("the model&apos;s justification for ISM-9007");
    const header = Object.entries(parts).find(([path]) => path.startsWith("word/header"));
    const footer = Object.entries(parts).find(([path]) => path.startsWith("word/footer"));
    expect(header?.[1]).toContain("PROTECTED");
    expect(footer?.[1]).toContain("PROTECTED");
  });

  test("any justification keeps the Markdown's tables whole and the DOCX valid XML", async () => {
    const rows = await decided();
    const invalidXml = /(?![\t\n\r])\p{Cc}|\p{Cs}|[\uFFFE\uFFFF]/u;
    await fc.assert(
      fc.asyncProperty(TEXT, async (justification) => {
        const odd = { ...rows, rows: rows.rows.map((row) => ({ ...row, justification })) };
        const draft = draftOf(odd);
        const table = reportMarkdown(draft)
          .split("\n")
          .filter((line) => line.startsWith("| ISM-9001 |"));
        for (const line of table) {
          expect(line.split(/(?<!\\)\|/)).toHaveLength(6);
        }
        const body = partsOf(unwrap(await reportDocx(draft)))["word/document.xml"] ?? "";
        expect(invalidXml.test(body)).toBe(false);
      }),
      { numRuns: 25 },
    );
  });
});
