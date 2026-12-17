import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import { type GapRequestRow, type Rfi, RfiId, type RfiLogRow } from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import {
  gapRequests,
  loadRuleInput,
  RULES,
  type RuleOutput,
  rfiLog,
  runTask,
  toMarkdown,
} from "@aa/rules";
import { RFIS_TABLE, tableRecord } from "@aa/store";
import { expectLabelledFindings, labelledFindings } from "./golden.ts";
import { modelStep } from "./model-step.ts";
import { ingestPack, type PackRun, packPath } from "./pack-engagement.ts";

/**
 * P3-T5 acceptance on the synthetic pack, as `aa gaps --rules-only` and `aa rfi add --from-gaps`
 * run it: with the pack's settings stored, every rule and then the gap requests run rules-only
 * and give the evidence register, the coverage gaps and a ranked RFI list; raised into the
 * encrypted RFI log, the requests come back as the FR-45 log. The gap requests' Markdown view is
 * a golden file: run with UPDATE_GOLDEN=1 to rewrite it after a deliberate change.
 */

const GOLDEN = join(import.meta.dir, "golden", "gap-requests.md");
const GAP_KINDS = new Set([
  "missing-document",
  "review-overdue",
  "certificate-expired",
  "not-covered",
  "reference-missing",
  "reference-unsupported",
]);

let pack: PackRun;
let outputs: RuleOutput[];
let requests: RuleOutput<GapRequestRow>;
const llm = throwingLlm();

const outputOf = (ruleId: string) => outputs.find((output) => output.ruleId === ruleId);

beforeAll(async () => {
  pack = await ingestPack();
  const run = unwrap(
    await runTask([...RULES, gapRequests], pack.input, { model: modelStep(llm), rulesOnly: true }),
  );
  outputs = [...run.rules];
  requests = outputs.at(-1) as RuleOutput<GapRequestRow>;
}, 60_000);

describe("aa gaps --rules-only on the synthetic pack", () => {
  test("runs every rule from the stored settings, without the model", () => {
    expect(llm.calls()).toBe(0);
    expect(outputs.flatMap((output) => output.skippedFor ?? [])).toEqual([
      "rfiLog",
      "interviews",
      "justifications",
    ]);
  });

  test("gives the evidence register, one row a file, and its labelled findings", () => {
    const register = outputOf("FR-40");
    expect(register?.rows.map((row) => packPath((row as { path: string }).path)).sort()).toEqual(
      pack.labels.files.map((file) => file.path).sort(),
    );
    if (register !== undefined) expectLabelledFindings(pack, register);
  });

  test("gives the coverage gaps and the document gaps the labels give", () => {
    const coverage = outputOf("FR-43");
    const documents = outputOf("FR-41");
    if (coverage === undefined || documents === undefined) throw new Error("not run");
    expectLabelledFindings(pack, coverage);
    expectLabelledFindings(pack, documents);
  });

  test("drafts one ranked request for each gap, linked to the controls it would resolve", async () => {
    const gaps = RULES.flatMap((rule) => labelledFindings(pack, rule.id)).filter((finding) =>
      GAP_KINDS.has(finding.kind),
    );
    const unique = new Set(
      gaps.map((finding) => `${finding.ruleId} ${finding.kind} ${finding.subject}`),
    );
    expect(requests.rows).toHaveLength(unique.size);
    expect(requests.rows.map((row) => row.rank)).toEqual(
      requests.rows.map((_, index) => index + 1),
    );
    const counts = requests.rows.map((row) => row.ismIds.length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    for (const row of requests.rows.filter((r) => r.kind === "not-covered")) {
      expect(row.ismIds).toEqual([row.subject as GapRequestRow["ismIds"][number]]);
    }
    const markdown = toMarkdown([requests]);
    if (process.env.UPDATE_GOLDEN === "1") await Bun.write(GOLDEN, markdown);
    expect(markdown).toBe(await Bun.file(GOLDEN).text());
  });

  test("raised into the encrypted RFI log, the requests are the FR-45 log and chase list", async () => {
    const rfis: Rfi[] = requests.rows.map((row) => ({
      id: RfiId.generate(),
      ismIds: [...row.ismIds],
      question: row.question,
      status: "open",
      raisedAt: "2026-11-30",
      due: "2026-12-14",
    }));
    unwrap(await pack.store.insertAll(rfis.map((rfi) => tableRecord(RFIS_TABLE, rfi))));
    const input = unwrap(await loadRuleInput(pack.store, { ...pack.context, asOf: "2026-12-20" }));
    const log = unwrap(await rfiLog.run(input));
    expect(log.skippedFor).toBeUndefined();
    const rows = log.rows as readonly RfiLogRow[];
    expect(rows.map((row) => row.question)).toEqual(requests.rows.map((row) => row.question));
    expect(rows[0]?.number).toBe("RFI-001");
    expect(log.findings.map((finding) => finding.kind)).toEqual(rows.map(() => "overdue-rfi"));
  });
});
