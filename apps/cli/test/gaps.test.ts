import { describe, expect, test } from "bun:test";
import { AuditVerifyReport } from "@aa/core";
import { scanForCanaries } from "@aa/store/testing";
import { parseOut } from "#src/rules/export.ts";
import { jsonErrorCode } from "./engagement-support.ts";
import { CANARY, EXPECTED, gapsReport, rulesWorld, settingsReport } from "./rules-support.ts";

const kinds = (report: ReturnType<typeof gapsReport>, ruleId: string) =>
  report.outputs
    .filter((output) => output.ruleId === ruleId)
    .flatMap((output) => output.findings.map((f) => [f.kind, f.subject]));

describe("aa gaps --rules-only", () => {
  test("--out takes a .md or .xlsx file name, whatever its case", () => {
    expect(parseOut("gaps.MD")).toEqual({ path: "gaps.MD", format: "markdown" });
    expect(parseOut("gaps.xlsx")).toEqual({ path: "gaps.xlsx", format: "xlsx" });
    expect(() => parseOut("gaps.txt")).toThrow("expected a .md or .xlsx file name");
  });

  test("runs every rule; one whose settings are not set is skipped and says so", async () => {
    const { aa } = await rulesWorld();
    const refused = await aa("gaps", "--json");
    expect(refused.code).toBe(1);
    expect(jsonErrorCode(refused)).toBe("USER_INVALID_ARGUMENT");

    const run = await aa("gaps", "--rules-only", "--as-of", "2026-12-01", "--json");
    expect(run.code).toBe(0);
    const report = gapsReport(run.stdout);
    const register = report.outputs.find((output) => output.ruleId === "FR-40");
    expect(register?.rows).toHaveLength(2);
    expect(report.engineRecord.filter((row) => row.status === "skipped")).toEqual([
      expect.objectContaining({
        step: "FR-41 Document set and currency",
        skippedFor: "documentSet",
      }),
      expect.objectContaining({ step: "FR-46 Interview packs", skippedFor: "interviews" }),
      expect.objectContaining({
        step: "FR-47 Justification wording",
        skippedFor: "justifications",
      }),
    ]);
    // The pinned fixture release is bundled, so coverage ran against its PROTECTED baseline.
    expect(kinds(report, "FR-43")).toEqual([
      ["not-covered", "ISM-9003"],
      ["not-covered", "ISM-9004"],
      ["not-covered", "ISM-9007"],
      ["not-covered", "ISM-9009"],
    ]);
    expect(report.engineRecord.every((row) => row.engine.kind === "rules")).toBe(true);

    const text = await aa("gaps", "--rules-only");
    expect(text.stdout).toContain(
      "FR-41 Document set and currency: skipped, not run without the assessment date and the expected-documents list",
    );
  }, 60_000);

  test("with the settings set, drafts requests ranked by the controls they would resolve", async () => {
    const { world, id, aa, settingsFile, outPath } = await rulesWorld();
    const expected = await settingsFile("expected.json", EXPECTED);
    const set = await aa(
      "rules",
      "set",
      "--assessment-date",
      "2026-11-30",
      "--expected-documents",
      expected,
      "--json",
    );
    expect(set.code).toBe(0);
    expect(settingsReport(set.stdout).changed).toEqual(["assessmentDate", "expectedDocuments"]);

    const markdown = outPath("gaps.md");
    const run = await aa("gaps", "--rules-only", "--out", markdown, "--json");
    expect(run.code).toBe(0);
    const report = gapsReport(run.stdout);
    expect(report.exported).toBe("markdown");
    expect(kinds(report, "FR-41")).toEqual([
      ["review-overdue", "POL-001"],
      ["missing-document", "IRP-001"],
    ]);
    expect(report.requests.map((r) => [r.rank, r.kind, r.subject, r.ismIds])).toEqual([
      [1, "missing-document", "IRP-001", ["ISM-9002"]],
      [2, "review-overdue", "POL-001", ["ISM-9001"]],
      [3, "not-covered", "ISM-9003", ["ISM-9003"]],
      [4, "not-covered", "ISM-9004", ["ISM-9004"]],
      [5, "not-covered", "ISM-9007", ["ISM-9007"]],
      [6, "not-covered", "ISM-9009", ["ISM-9009"]],
      [7, "reference-missing", "POL-001 section 4", ["ISM-9001"]],
    ]);
    const view = await Bun.file(markdown).text();
    expect(view).toContain("## Gap requests (FR-45)");
    expect(view).toContain("## Engine record (FR-50)");

    const workbook = outPath("gaps.xlsx");
    expect((await aa("gaps", "--rules-only", "--out", workbook)).code).toBe(0);
    // An XLSX workbook is a zip; the views' own tests read its sheets back.
    expect((await Bun.file(workbook).bytes()).subarray(0, 2)).toEqual(
      Uint8Array.from([0x50, 0x4b]),
    );
    const again = await aa("gaps", "--rules-only", "--out", workbook, "--json");
    expect(jsonErrorCode(again)).toBe("USER_CONFLICT");

    const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verify.stdout)).status).not.toBe("tampered");
    const scan = await scanForCanaries(world.dataRoot, [CANARY, CANARY.toLowerCase()]);
    expect(scan.hits).toEqual([]);
  }, 60_000);

  test("the firm's lint rule set stored with aa rules set changes the matrix lint", async () => {
    const { aa, settingsFile } = await rulesWorld();
    const lint = async () => {
      const run = await aa("gaps", "--rules-only", "--json");
      expect(run.code).toBe(0);
      const output = gapsReport(run.stdout).outputs.find((o) => o.ruleId === "FR-48");
      return (output?.rows ?? []) as { check: string; severity: string; control: string }[];
    };
    expect((await lint()).map((p) => [p.check, p.severity, p.control])).toEqual([
      ["no-justification", "error", "ISM-9001"],
      ["no-justification", "error", "ism-9002"],
      ["malformed-id", "error", "ism-9002"],
    ]);
    const rules = await settingsFile("lint.json", {
      severities: { "no-justification": "off", "malformed-id": "warning" },
      checks: [
        {
          id: "statement-cites-policy",
          column: "statement",
          pattern: "POL-",
          when: "matches",
          severity: "warning",
          message: "Synthetic firm check.",
        },
      ],
    });
    expect((await aa("rules", "set", "--lint-rules", rules)).code).toBe(0);
    expect((await lint()).map((p) => [p.check, p.severity, p.control])).toEqual([
      ["malformed-id", "warning", "ism-9002"],
      ["statement-cites-policy", "warning", "ISM-9001"],
    ]);
  }, 60_000);
});
