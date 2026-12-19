import { describe, expect, test } from "bun:test";
import { unwrap } from "@aa/store/testing";
import { documentsReviewed } from "#src/rules/documents-reviewed.ts";
import { redactionCheck } from "#src/rules/redaction-check.ts";
import { findSensitive } from "#src/sensitive.ts";
import { document, frontPage, inputOf } from "./support.ts";

const POLICY = frontPage("Access Control Policy", {
  "Document ID": "POL-002",
  Version: "2.0",
  Approved: "2024-06-10",
});

describe("FR-49 documents-reviewed appendix", () => {
  test("lists every file in path order with its facts, kind, marking and hash", async () => {
    const output = unwrap(
      await documentsReviewed.run(
        inputOf(
          document("b/policy.docx", [POLICY], { sha256: "a".repeat(64) }),
          document("a/scan.png", [], { parseStatus: "failed", parseFailure: "parse_failed" }),
        ),
      ),
    );
    expect(output.rows).toEqual([
      {
        path: "a/scan.png",
        label: "OS",
        sha256: expect.any(String),
        readable: false,
      },
      {
        path: "b/policy.docx",
        title: "Access Control Policy",
        kind: "policy",
        documentId: "POL-002",
        version: "2.0",
        approved: "2024-06-10",
        label: "OS",
        sha256: "a".repeat(64),
        readable: true,
      },
    ]);
    expect(output.table.headers.slice(0, 2)).toEqual(["Document", "Type"]);
    expect(output.table.rows[1]?.[1]).toBe("policy");
    expect(output.table.rows[0]?.[0]).toBe("a/scan.png");
    expect(output.findings).toEqual([]);
  });
});

describe("sensitive text", () => {
  test("finds a credential after its label, with its account", () => {
    expect(findSensitive("Notes: the job uses svc-app password: Synthetic-Pass-99.")).toEqual([
      { kind: "secret", what: "password", quote: "svc-app password: Synthetic-Pass-99" },
    ]);
  });

  test("finds keys and tokens of a known shape", () => {
    const key = "sk-test-PLANTED-0000000000000000";
    expect(findSensitive(`config key ${key}`)).toEqual([
      { kind: "secret", what: "key or token", quote: key },
    ]);
  });

  test("quotes the sentence that holds personal information", () => {
    const line = "Notes: Called back. Their mobile is 0400 000 000 and email sam@gmail.example.";
    expect(findSensitive(line)).toEqual([
      {
        kind: "personal-information",
        what: "mobile number",
        quote: "Their mobile is 0400 000 000 and email sam@gmail.example.",
      },
      {
        kind: "personal-information",
        what: "personal email address",
        quote: "Their mobile is 0400 000 000 and email sam@gmail.example.",
      },
    ]);
    expect(findSensitive("Date of birth: 01/02/1990").map((f) => f.what)).toEqual([
      "date of birth",
    ]);
  });

  test("leaves policy wording, logs and work details alone", () => {
    for (const line of [
      "Minimum password length: 8",
      "Password: required for every account",
      "Passwords must be at least 14 characters long.",
      "sshd: Failed password for invalid user admin from 203.0.113.5",
      "Analyst: Taylor Brandvold, analyst@qss.example, extension 4021",
      "Change ticket: CHG-2026-0001",
    ]) {
      expect(findSensitive(line)).toEqual([]);
    }
  });
});

describe("FR-49 redaction check", () => {
  test("one finding per file and kind, named by its record id or else its path", async () => {
    const ticket = [
      "Incident ticket: INC-2026-0001",
      "Notes: svc-app password: Synthetic-Pass-99",
      "Caller mobile 0400 000 000. Home address 1 Example Street.",
    ].join("\n");
    const output = unwrap(
      await redactionCheck.run(
        inputOf(
          document("t/inc-1.txt", [ticket, ticket.split("\n").slice(1).join("\n")]),
          document("notes.txt", ["Call 0400 111 222 after five."]),
          document("clean.txt", ["Nothing here."]),
        ),
      ),
    );
    expect(output.findings).toEqual([
      {
        ruleId: "FR-49",
        kind: "personal-information",
        subject: "notes.txt",
        paths: ["notes.txt"],
        quotes: [{ path: "notes.txt", quote: "Call 0400 111 222 after five." }],
        detail: expect.any(String),
      },
      {
        ruleId: "FR-49",
        kind: "secret",
        subject: "INC-2026-0001",
        paths: ["t/inc-1.txt"],
        quotes: [{ path: "t/inc-1.txt", quote: "svc-app password: Synthetic-Pass-99" }],
        detail: expect.any(String),
      },
      {
        ruleId: "FR-49",
        kind: "personal-information",
        subject: "INC-2026-0001",
        paths: ["t/inc-1.txt"],
        quotes: [
          { path: "t/inc-1.txt", quote: "Caller mobile 0400 000 000." },
          { path: "t/inc-1.txt", quote: "Home address 1 Example Street." },
        ],
        detail: expect.any(String),
      },
    ]);
    expect(output.rows.map((row) => [row.subject, row.what])).toEqual([
      ["notes.txt", "mobile number"],
      ["INC-2026-0001", "password"],
      ["INC-2026-0001", "mobile number"],
      ["INC-2026-0001", "home address"],
    ]);
  });
});
