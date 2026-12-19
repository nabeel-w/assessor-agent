import { describe, expect, test } from "bun:test";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { document, frontPage, inputOf } from "./support.ts";

const POLICY = frontPage("Access Control Policy", {
  "Document ID": "POL-002",
  Version: "2.0",
  Status: "Approved",
  Approved: "2024-06-10",
});
const DRAFT = frontPage("Backup Policy", {
  "Document ID": "POL-005",
  Status: "DRAFT - not approved",
});
const LONG_TEXT = `${POLICY}\n${"Access is reviewed every quarter by the system owner. ".repeat(6)}`;

const run = async (...documents: Parameters<typeof inputOf>) =>
  unwrap(await evidenceRegister.run(inputOf(...documents)));

describe("FR-40 evidence register", () => {
  test("lists every file in path order with its front-page facts", async () => {
    const output = await run(document("b/policy.docx", [POLICY]), document("a/log.txt", ["x"]));
    expect(output.rows.map((row) => row.path)).toEqual(["a/log.txt", "b/policy.docx"]);
    expect(output.rows[1]).toMatchObject({
      title: "Access Control Policy",
      kind: "policy",
      documentId: "POL-002",
      approved: "2024-06-10",
      label: "OS",
      draft: false,
    });
    expect(output.rows[1]?.duplicateOf).toBeUndefined();
    expect(output.findings).toEqual([]);
  });

  test("a byte-for-byte copy is a duplicate of the shorter path, whatever the order", async () => {
    const sha256 = "f".repeat(64);
    const output = await run(
      document("procedures/patch-final.md", [POLICY], { sha256 }),
      document("procedures/patch.md", [POLICY], { sha256 }),
    );
    expect(output.findings).toEqual([
      {
        ruleId: "FR-40",
        kind: "duplicate",
        subject: "procedures/patch-final.md",
        paths: ["procedures/patch.md", "procedures/patch-final.md"],
        quotes: [],
        detail: "A byte-for-byte copy of another evidence file, under a second name.",
      },
    ]);
    expect(output.rows.find((row) => row.path === "procedures/patch-final.md")?.duplicateOf).toBe(
      "procedures/patch.md",
    );
  });

  test("a copy handed over on an earlier day is the original, whatever its name", async () => {
    const sha256 = "e".repeat(64);
    const output = await run(
      document("procedures/patch.md", [POLICY], { sha256, ingestedAt: "2026-12-16T09:00:00.000Z" }),
      document("procedures/patch-final.md", [POLICY], {
        sha256,
        ingestedAt: "2026-12-15T09:00:00.000Z",
      }),
    );
    expect(output.findings.map((finding) => finding.paths)).toEqual([
      ["procedures/patch-final.md", "procedures/patch.md"],
    ]);
  });

  test("the same text in another file is a duplicate; a short note is not", async () => {
    const output = await run(
      document("policy.docx", [LONG_TEXT]),
      document("old/policy.docx", [LONG_TEXT.toUpperCase().replaceAll("\n", "\n\n")]),
      document("note-1.txt", ["Checked."]),
      document("note-2.txt", ["Checked."]),
    );
    expect(output.findings.map((f) => [f.kind, f.subject, f.paths])).toEqual([
      ["duplicate", "old/policy.docx", ["policy.docx", "old/policy.docx"]],
    ]);
    expect(output.findings[0]?.detail).toContain("same text");
  });

  test("a draft is flagged with the line that marks it", async () => {
    const output = await run(document("policies/backup-policy.docx", [DRAFT]));
    expect(output.findings).toEqual([
      {
        ruleId: "FR-40",
        kind: "draft",
        subject: "policies/backup-policy.docx",
        paths: ["policies/backup-policy.docx"],
        quotes: [{ path: "policies/backup-policy.docx", quote: "Status: DRAFT - not approved" }],
        detail: "The document is marked as a draft and has no approval date.",
      },
    ]);
    expect(output.rows[0]?.draft).toBe(true);
  });

  test("records the rules engine and builds its table from its columns", async () => {
    const output = await run(document("p.docx", [POLICY]));
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-40", version: 1 });
    expect(output.table.headers[0]).toBe("File");
    expect(output.table.rows[0]?.[0]).toBe("p.docx");
    expect(output.table.rows[0]).toHaveLength(output.table.headers.length);
  });

  test("one row per file, and every duplicate points at a listed original", async () => {
    const files = fc.array(fc.tuple(fc.constantFrom("a", "b", "c"), fc.nat(3)), { maxLength: 12 });
    await fc.assert(
      fc.asyncProperty(files, async (specs) => {
        const documents = specs.map(([text, hash], i) =>
          document(`f/${i}.txt`, [text], { sha256: String(hash).repeat(64) }),
        );
        const output = await run(...documents);
        expect(output.rows).toHaveLength(documents.length);
        const paths = new Set(output.rows.map((row) => row.path));
        for (const finding of output.findings) {
          expect(finding.paths.every((path) => paths.has(path))).toBe(true);
          expect(finding.paths[1]).toBe(finding.subject);
        }
        const hashes = new Set(specs.map(([, hash]) => hash));
        expect(output.findings).toHaveLength(documents.length - hashes.size);
      }),
      { numRuns: 100 },
    );
  });
});
