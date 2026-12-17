import { describe, expect, test } from "bun:test";
import { errorCode, unwrap } from "@aa/audit/testing";
import { DecisionId, ProposalId, ScopeMarkId } from "@aa/core";
import { DECISIONS_TABLE, SCOPE_MARKS_TABLE } from "@aa/store";
import { loadDecidedControls } from "#src/index.ts";
import { CANARY, decidedEngagement, source } from "./matrix-support.ts";

describe("loadDecidedControls (principle P4, FR-31)", () => {
  test("rows are the controls an assessor decided; a proposal alone is never one", async () => {
    const engagement = await decidedEngagement();
    const decided = unwrap(await loadDecidedControls(engagement.store, source));
    expect(decided.rows.map((row) => row.control.ismId)).toEqual([
      "ISM-9001",
      "ISM-9002",
      "ISM-9007",
    ]);
    expect(decided.undecided).toEqual(["ISM-9003"]);
    expect(decided).toMatchObject({ ismVersion: "2000.01", classification: "OS" });
    unwrap(await engagement.store.close());
  });

  test("each row's outcome is its current decision's, never the proposal's", async () => {
    const engagement = await decidedEngagement();
    const { rows } = unwrap(await loadDecidedControls(engagement.store, source));
    const newest = engagement.decisions.at(-1);
    expect(rows.map((row) => row.outcome.outcome)).toEqual([
      "Effective",
      "Not implemented",
      "No visibility",
    ]);
    expect(rows[2]?.decision).toEqual(newest);
    expect(rows[2]?.outcome.decisionId).toBe(newest?.id);
    unwrap(await engagement.store.close());
  });

  test("an accept carries the proposal's grade, justification and citations", async () => {
    const engagement = await decidedEngagement();
    const [accepted] = unwrap(await loadDecidedControls(engagement.store, source)).rows;
    expect(accepted?.evidenceQuality).toBe("Good");
    expect(accepted?.justification).toBe(engagement.proposals.accepted.rationale);
    expect(accepted?.evidence.map(({ fileId: _f, sha256: _s, ...where }) => where)).toEqual([
      {
        path: `policies/${CANARY}-patching.pdf`,
        page: 3,
        lineStart: 10,
        lineEnd: 12,
        label: "OS",
      },
      { path: "exports/firewall.xlsx", page: 1, cellRange: "A1:C4", label: "P" },
    ]);
    unwrap(await engagement.store.close());
  });

  test("an edit keeps the citations but not the model's grade; a reject cites nothing", async () => {
    const engagement = await decidedEngagement();
    const [, edited, rejected] = unwrap(await loadDecidedControls(engagement.store, source)).rows;
    expect(edited?.evidenceQuality).toBeUndefined();
    expect(edited?.justification).toBe(`${CANARY}: patches lag the policy by months.`);
    expect(edited?.evidence.map((reference) => reference.path)).toEqual([
      `policies/${CANARY}-patching.pdf`,
    ]);
    expect(rejected?.evidenceQuality).toBeUndefined();
    expect(rejected?.evidence).toEqual([]);
    unwrap(await engagement.store.close());
  });

  test("the label is the highest of the engagement's and every cited file's (SR-12)", async () => {
    const engagement = await decidedEngagement();
    expect(unwrap(await loadDecidedControls(engagement.store, source)).label).toBe("P");
    unwrap(await engagement.store.close());
  });

  test("a control marked out of scope is neither a row nor undecided", async () => {
    const engagement = await decidedEngagement();
    const marks = [
      { ismId: "ISM-9003", reason: "Synthetic: no incident register in the boundary." },
      { ismId: "ISM-9001", reason: "Synthetic: inherited from the platform." },
    ];
    for (const mark of marks) {
      const record = { id: ScopeMarkId.generate(), inScope: false, ...mark };
      unwrap(await engagement.store.insert(SCOPE_MARKS_TABLE, record));
    }
    const decided = unwrap(await loadDecidedControls(engagement.store, source));
    expect(decided.rows.map((row) => row.control.ismId)).toEqual(["ISM-9002", "ISM-9007"]);
    expect(decided.undecided).toEqual([]);
    unwrap(await engagement.store.close());
  });

  test("a decision naming a proposal the store does not hold is tampering", async () => {
    const engagement = await decidedEngagement();
    const orphan = {
      id: DecisionId.generate(),
      proposalId: ProposalId.generate(),
      ismId: "ISM-9003",
      action: "accept" as const,
      outcome: "Effective" as const,
      assessor: "Synthetic Assessor",
      at: "2026-12-17T02:00:00Z",
    };
    unwrap(await engagement.store.insert(DECISIONS_TABLE, orphan));
    const loaded = await loadDecidedControls(engagement.store, source);
    expect(errorCode(loaded)).toBe("SECURITY_TAMPER_DETECTED");
    unwrap(await engagement.store.close());
  });
});
