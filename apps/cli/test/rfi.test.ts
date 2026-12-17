import { describe, expect, test } from "bun:test";
import { AuditVerifyReport, LintReport } from "@aa/core";
import { scanForCanaries } from "@aa/store/testing";
import { jsonErrorCode } from "./engagement-support.ts";
import { CANARY, EXPECTED, rfiReport, rulesWorld, settingsReport } from "./rules-support.ts";
import { runAa } from "./run-aa.ts";

describe("aa rfi", () => {
  test("raises requests from the gaps and by hand, numbers them, answers, closes and chases them", async () => {
    const { world, id, aa, settingsFile, outPath } = await rulesWorld();
    const empty = rfiReport((await aa("rfi", "--as-of", "2026-11-30", "--json")).stdout);
    expect(empty).toMatchObject({ raised: 0, log: [], chase: [], asOf: "2026-11-30" });

    const expected = await settingsFile("expected.json", EXPECTED);
    await aa("rules", "set", "--assessment-date", "2026-11-30", "--expected-documents", expected);
    const dates = ["--raised", "2026-11-30", "--due", "2026-12-14", "--json"];
    const raised = rfiReport((await aa("rfi", "add", "--from-gaps", ...dates)).stdout);
    expect(raised.raised).toBe(7);
    expect(raised.log.map((row) => [row.number, row.ismIds])).toEqual([
      ["RFI-001", ["ISM-9002"]],
      ["RFI-002", ["ISM-9001"]],
      ["RFI-003", ["ISM-9003"]],
      ["RFI-004", ["ISM-9004"]],
      ["RFI-005", ["ISM-9007"]],
      ["RFI-006", ["ISM-9009"]],
      ["RFI-007", ["ISM-9001"]],
    ]);
    // The same gaps again raise nothing new.
    expect(rfiReport((await aa("rfi", "add", "--from-gaps", ...dates)).stdout).raised).toBe(0);
    const question = `Please show the ${CANARY} console.`;
    const byHand = await aa(
      "rfi",
      "add",
      "--question",
      question,
      "--control",
      "ism 9004",
      ...dates,
    );
    expect(rfiReport(byHand.stdout).log.at(-1)).toMatchObject({
      number: "RFI-008",
      question,
      ismIds: ["ISM-9004"],
      status: "open",
    });

    const answer = ["--answer", "Synthetic answer.", "--json"];
    expect(
      rfiReport((await aa("rfi", "answer", "rfi-001", ...answer)).stdout).log[0],
    ).toMatchObject({
      status: "answered",
      answer: "Synthetic answer.",
    });
    const closed = rfiReport(
      (await aa("rfi", "close", "RFI-002", "--on", "2026-12-05", "--json")).stdout,
    );
    expect(closed.log[1]).toMatchObject({ status: "closed", closedAt: "2026-12-05", daysOpen: 5 });
    expect(jsonErrorCode(await aa("rfi", "close", "RFI-002", "--json"))).toBe("USER_CONFLICT");
    expect(jsonErrorCode(await aa("rfi", "answer", "RFI-099", ...answer))).toBe("USER_NOT_FOUND");
    expect(jsonErrorCode(await aa("rfi", "add", "--json"))).toBe("USER_INVALID_ARGUMENT");

    const out = outPath("rfi.md");
    const chase = rfiReport(
      (await aa("rfi", "--as-of", "2026-12-20", "--out", out, "--json")).stdout,
    );
    expect(chase.chase.map((item) => [item.kind, item.subject])).toEqual([
      ["overdue-rfi", "RFI-003"],
      ["overdue-rfi", "RFI-004"],
      ["overdue-rfi", "RFI-005"],
      ["overdue-rfi", "RFI-006"],
      ["overdue-rfi", "RFI-007"],
      ["overdue-rfi", "RFI-008"],
    ]);
    expect(await Bun.file(out).text()).toContain("| RFI-008 | open |");
    expect((await aa("rfi")).stdout).toContain("RFI-001 answered");

    const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verify.stdout)).status).not.toBe("tampered");
    const scan = await scanForCanaries(world.dataRoot, [CANARY, CANARY.toLowerCase()]);
    expect(scan.hits).toEqual([]);
  }, 60_000);

  test("a control id that is not one is refused before anything is unlocked", async () => {
    const run = await runAa([
      "rfi",
      "add",
      "--engagement",
      "x",
      "--question",
      "Q?",
      "--control",
      "abc",
    ]);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("expected an ISM control id");
  });
});

describe("aa rules set and show", () => {
  test("store each setting from its file, remove one with --unset, and refuse a bad file", async () => {
    const { aa, settingsFile } = await rulesWorld();
    expect(settingsReport((await aa("rules", "show", "--json")).stdout).settings).toEqual({});
    const interviews = await settingsFile("interviews.json", {
      questions: [{ role: "System owner", question: "Who approves?", ismIds: [], bring: [] }],
    });
    const set = settingsReport(
      (await aa("rules", "set", "--interviews", interviews, "--json")).stdout,
    );
    expect(set.changed).toEqual(["interviews"]);
    expect(set.settings.interviews?.[0]?.role).toBe("System owner");
    const bad = await settingsFile("scope.json", ["not a control"]);
    expect(jsonErrorCode(await aa("rules", "set", "--scope", bad, "--json"))).toBe(
      "USER_INVALID_ARGUMENT",
    );
    const missing = await aa("rules", "set", "--scope", "/nonexistent/scope.json", "--json");
    expect(jsonErrorCode(missing)).toBe("USER_NOT_FOUND");
    const unset = settingsReport(
      (await aa("rules", "set", "--unset", "interviews", "--json")).stdout,
    );
    expect(unset).toMatchObject({ settings: {}, changed: ["interviews"] });
    expect((await aa("rules", "show")).stdout).toContain("None set.");
  }, 60_000);
});

describe("aa lint", () => {
  test("lints the matrices in the evidence, exits 1 on errors, and applies the firm's rule set", async () => {
    const { aa, settingsFile } = await rulesWorld();
    const built = await aa("lint", "--json");
    expect(built.code).toBe(1);
    const builtIn = LintReport.parse(JSON.parse(built.stdout));
    expect(builtIn.errors).toBe(3);
    expect(builtIn.problems.map((p) => [p.check, p.control])).toEqual([
      ["no-justification", "ISM-9001"],
      ["no-justification", "ism-9002"],
      ["malformed-id", "ism-9002"],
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
    const firm = await aa("lint", "--json");
    expect(firm.code).toBe(0);
    const report = LintReport.parse(JSON.parse(firm.stdout));
    expect(report.errors).toBe(0);
    expect(report.problems.map((p) => [p.check, p.severity, p.control])).toEqual([
      ["malformed-id", "warning", "ism-9002"],
      ["statement-cites-policy", "warning", "ISM-9001"],
    ]);
  }, 60_000);
});
