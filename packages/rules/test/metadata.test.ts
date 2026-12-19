import { describe, expect, test } from "bun:test";
import { ChunkId } from "@aa/core";
import { documentMetadata, FRONT_LINES } from "#src/metadata.ts";
import { document, frontPage } from "./support.ts";

const APPROVED_FIELDS = {
  "Document ID": "POL-004",
  Version: "2.1",
  Status: "Approved",
  Approved: "2026-04-20",
  "Next review due": "2027-04-20",
  Owner: "Sam Example, IT Operations Manager",
};

describe("documentMetadata", () => {
  test("reads a document's front page, title from the line before its id", () => {
    const meta = documentMetadata(
      document("p.docx", [frontPage("Patch Management Policy", APPROVED_FIELDS)]),
    );
    expect(meta).toEqual({
      title: "Patch Management Policy",
      kind: "policy",
      documentId: "POL-004",
      version: "2.1",
      status: "Approved",
      approved: "2026-04-20",
      reviewDue: "2027-04-20",
      owner: "Sam Example, IT Operations Manager",
      draft: false,
    });
  });

  test("takes the title of a Markdown heading after the organisation's name", () => {
    const text = `# Synthetic Services - Security Risk Management Plan\n\nDocument ID: SRMP-001`;
    expect(documentMetadata(document("p.md", [text]))).toMatchObject({
      title: "Security Risk Management Plan",
      kind: "plan",
    });
  });

  test("reads fields split across chunks, and from the file's own text only", () => {
    const doc = document("p.docx", ["Backup Standard", "Document ID: STD-009\nVersion: 0.3"]);
    const inner = {
      id: ChunkId.generate(),
      fileId: doc.file.id,
      text: "Owner: Someone",
      tokens: 2,
    };
    const withInner = { ...doc, chunks: [...doc.chunks, { ...inner, entryPath: ["inner.txt"] }] };
    expect(documentMetadata(withInner)).toEqual({
      title: "Backup Standard",
      kind: "standard",
      documentId: "STD-009",
      version: "0.3",
      draft: false,
    });
  });

  test("an email's title is its subject", () => {
    const mail = "From: a@x.example\nSubject: Backup job NIGHTLY failed\n\nBody text.";
    expect(documentMetadata(document("m.eml", [mail]))).toEqual({
      title: "Backup job NIGHTLY failed",
      draft: false,
    });
  });

  test("leaves out an id or date that is not in its form", () => {
    const fields = { ...APPROVED_FIELDS, "Document ID": "policy four", Approved: "20 April 2026" };
    const meta = documentMetadata(
      document("p.docx", [frontPage("Patch Management Policy", fields)]),
    );
    expect(meta.documentId).toBeUndefined();
    expect(meta.approved).toBeUndefined();
    expect(meta.reviewDue).toBe("2027-04-20");
  });

  test("reads only the front page", () => {
    const filler = Array.from({ length: FRONT_LINES }, (_, i) => `log line ${i}`);
    const meta = documentMetadata(
      document("a.log", [[...filler, "Version: 9", "DRAFT"].join("\n")]),
    );
    expect(meta).toEqual({ kind: "log", draft: false });
  });

  test.each([
    [
      "a status that says draft",
      { ...APPROVED_FIELDS, Status: "DRAFT - not approved" },
      "Status: DRAFT - not approved",
    ],
    ["a DRAFT mark on its own line", { ...APPROVED_FIELDS, Note: "x\nDRAFT" }, "DRAFT"],
  ])("flags %s, quoting the line", (_name, fields, mark) => {
    const meta = documentMetadata(document("p.docx", [frontPage("Backup Policy", fields)]));
    expect(meta.draft).toBe(true);
    expect(meta.draftMark).toBe(mark);
  });

  test("a word like 'drafted' in the text is no draft mark", () => {
    const text = `${frontPage("Backup Policy", APPROVED_FIELDS)}\nThis policy was drafted in 2025.`;
    expect(documentMetadata(document("p.docx", [text])).draft).toBe(false);
  });

  test.each([
    ["scans/console.png", "image/png", "scan"],
    ["scans/approval.tif", "image/tiff", "scan"],
    ["mail/notice.eml", "message/rfc822", "email"],
    ["archives/upload.zip", "application/zip", "archive"],
    [
      "registers/assets.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "spreadsheet",
    ],
    ["logs/auth.log", "text/plain", "log"],
    ["configs/jobs.csv", "text/csv", undefined],
    ["notes/readme.txt", "text/plain", undefined],
  ] as const)(
    "a file at %p of type %p with no titled front page is a %p",
    (path, mediaType, kind) => {
      expect(documentMetadata(document(path, ["Some text."], { mediaType })).kind).toBe(kind);
    },
  );

  test("a titled front page names the kind before the file type does", () => {
    const text = frontPage("Security committee minutes 2026-02-18", { "Document ID": "MIN-001" });
    expect(documentMetadata(document("minutes/feb.md", [text])).kind).toBe("minutes");
    const policy = frontPage("Backup Policy", APPROVED_FIELDS);
    const scanned = document("scans/policy.png", [policy], { mediaType: "image/png" });
    expect(documentMetadata(scanned).kind).toBe("policy");
  });
});
