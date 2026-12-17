import { describe, expect, test } from "bun:test";
import {
  currentDecisions,
  Decision,
  DecisionId,
  decidedOutcome,
  decidedOutcomes,
  isStoredInClear,
  newestPerControl,
  ProposalId,
} from "#src/index.ts";

const decision = (over: Partial<Decision> = {}): Decision => ({
  id: DecisionId.generate(),
  proposalId: ProposalId.generate(),
  ismId: "ISM-1234",
  action: "accept",
  outcome: "Effective",
  assessor: "Synthetic Assessor",
  at: "2026-12-17T10:00:00Z",
  ...over,
});

describe("Decision (BUILD-SPEC Appendix A, FR-30)", () => {
  test("keeps only the id in clear", () => {
    const clear = Object.entries(Decision.shape).filter(([, field]) => isStoredInClear(field));
    expect(clear.map(([name]) => name)).toEqual(["id"]);
  });

  test("a reject must say why; a blank reason is no reason", () => {
    const reject = decision({ action: "reject", outcome: "Not assessed" });
    expect(Decision.safeParse(reject).success).toBe(false);
    expect(Decision.safeParse({ ...reject, rationale: "   " }).success).toBe(false);
    const why = Decision.parse({ ...reject, rationale: "  Evidence is out of date.  " });
    expect(why.rationale).toBe("Evidence is out of date.");
  });

  test("an accept or a reject acts on a proposal; an edit may stand alone", () => {
    const { proposalId: _, ...alone } = decision();
    expect(Decision.safeParse(alone).success).toBe(false);
    expect(Decision.safeParse({ ...alone, action: "reject", rationale: "No." }).success).toBe(
      false,
    );
    expect(Decision.safeParse({ ...alone, action: "edit" }).success).toBe(true);
  });

  test("refuses words outside the IRAP outcomes, an empty assessor and unknown fields", () => {
    expect(Decision.safeParse({ ...decision(), outcome: "Mostly effective" }).success).toBe(false);
    expect(Decision.safeParse({ ...decision(), assessor: " " }).success).toBe(false);
    expect(Decision.safeParse({ ...decision(), assessor: "A\u202eB" }).success).toBe(false);
    expect(Decision.safeParse({ ...decision(), model: "x" }).success).toBe(false);
  });
});

describe("current decisions and decided outcomes (FR-31, principle P4)", () => {
  test("the newest decision per control counts, sorted by ISM id", () => {
    const first = decision({ ismId: "ISM-2000", outcome: "Effective" });
    const other = decision({ ismId: "ISM-1000", outcome: "Not applicable", action: "edit" });
    const later = decision({ ismId: "ISM-2000", outcome: "Ineffective", action: "edit" });
    expect(currentDecisions([later, first, other])).toEqual([other, later]);
    expect(newestPerControl([])).toEqual([]);
    expect(decidedOutcomes([first, later, other])).toEqual([
      decidedOutcome(other),
      decidedOutcome(later),
    ]);
    expect(decidedOutcome(later)).toEqual({
      ismId: "ISM-2000",
      outcome: "Ineffective",
      decisionId: later.id,
    } as ReturnType<typeof decidedOutcome>);
  });
});
