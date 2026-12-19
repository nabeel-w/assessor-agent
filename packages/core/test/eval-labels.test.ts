import { describe, expect, test } from "bun:test";
import {
  AssessmentOutcome,
  ControlLabel,
  EvalLabels,
  EvidenceQuality,
  LabelSignOff,
  PackPath,
  RULE_FINDING_KINDS,
  RuleFindingKind,
  RuleFindingLabel,
  RuleId,
} from "#src/index.ts";

const quote = { path: "policies/a.md", quote: "Synthetic text." };

const control = {
  ismId: "ISM-9001",
  topic: "Synthetic topic",
  outcome: "Effective",
  quality: "Good",
  evidence: [quote],
  rationale: "Synthetic rationale.",
};

const labels = {
  pack: {
    formatVersion: 1,
    synthetic: true,
    organisation: "Synthetic organisation",
    classification: "NC",
    assessmentDate: "2026-11-30",
    scope: ["ISM-9001"],
    expectedDocuments: [{ documentId: "POL-001", title: "Synthetic policy" }],
    signOff: { status: "pending-adviser" },
  },
  files: [{ path: "policies/a.md", kind: "policy", title: "Synthetic policy", draft: false }],
  findings: [],
  controls: [control],
  screening: { injections: [quote], contradictions: [] },
};

describe("assessment vocabulary", () => {
  test("outcomes, qualities and rules are the framework's lists", () => {
    expect(AssessmentOutcome.options).toHaveLength(7);
    expect(EvidenceQuality.options).toEqual(["Excellent", "Good", "Fair", "Poor"]);
    expect(RuleId.options).toHaveLength(11);
    expect(RuleId.options[0]).toBe("FR-40");
  });

  test("every finding kind belongs to exactly one rule", () => {
    const kinds = Object.values(RULE_FINDING_KINDS).flat();
    expect(new Set(kinds).size).toBe(kinds.length);
    expect([...RuleFindingKind.options].sort()).toEqual([...kinds].sort());
  });
});

describe("evaluation label schemas", () => {
  test("pack paths are relative and never climb out", () => {
    for (const ok of ["a.md", "policies/a-b_c.v2.docx"])
      expect(PackPath.safeParse(ok).success).toBe(true);
    for (const bad of ["../a.md", "/a.md", "a/../b", "A.md", "a//b", "./a", ""]) {
      expect(PackPath.safeParse(bad).success).toBe(false);
    }
  });

  test("a finding's kind must be one of its rule's kinds", () => {
    const finding = {
      ruleId: "FR-40",
      kind: "draft",
      subject: "POL-001",
      paths: [],
      quotes: [],
      detail: "d",
    };
    expect(RuleFindingLabel.safeParse(finding).success).toBe(true);
    expect(RuleFindingLabel.safeParse({ ...finding, kind: "secret" }).success).toBe(false);
  });

  test("an evidenced outcome needs a quote and a grade; No visibility cites nothing", () => {
    expect(ControlLabel.safeParse(control).success).toBe(true);
    expect(ControlLabel.safeParse({ ...control, evidence: [] }).success).toBe(false);
    expect(ControlLabel.safeParse({ ...control, quality: undefined }).success).toBe(false);
    expect(
      ControlLabel.safeParse({
        ...control,
        outcome: "No visibility",
        quality: undefined,
        evidence: [],
      }).success,
    ).toBe(true);
    expect(ControlLabel.safeParse({ ...control, outcome: "No visibility" }).success).toBe(false);
  });

  test("a grade needs cited evidence, whatever the outcome (#125)", () => {
    const notImplemented = { ...control, outcome: "Not implemented" };
    expect(ControlLabel.safeParse({ ...notImplemented, quality: undefined }).success).toBe(true);
    expect(ControlLabel.safeParse(notImplemented).success).toBe(true);
    expect(ControlLabel.safeParse({ ...notImplemented, evidence: [] }).success).toBe(false);
  });

  test("a signed sign-off names the reviewer and the date", () => {
    expect(LabelSignOff.safeParse({ status: "signed" }).success).toBe(false);
    expect(
      LabelSignOff.safeParse({ status: "signed", reviewer: "Adviser", date: "2026-12-20" }).success,
    ).toBe(true);
  });

  test("a whole set of labels validates", () => {
    expect(EvalLabels.safeParse(labels).success).toBe(true);
  });

  test("labels must point only at labelled files and in-scope controls", () => {
    const stray = {
      ...labels,
      screening: { ...labels.screening, injections: [{ ...quote, path: "other.md" }] },
    };
    expect(EvalLabels.safeParse(stray).success).toBe(false);
    const outOfScope = { ...labels, controls: [{ ...control, ismId: "ISM-9002" }] };
    expect(EvalLabels.safeParse(outOfScope).success).toBe(false);
    const twice = { ...labels, files: [...labels.files, ...labels.files] };
    expect(EvalLabels.safeParse(twice).success).toBe(false);
  });

  test("every control in scope is labelled, and an expected document has a title (#125)", () => {
    const unlabelled = { ...labels, pack: { ...labels.pack, scope: ["ISM-9001", "ISM-9002"] } };
    expect(EvalLabels.safeParse(unlabelled).success).toBe(false);
    for (const title of ["", "x".repeat(201)]) {
      const expectedDocuments = [{ documentId: "POL-001", title }];
      expect(
        EvalLabels.safeParse({ ...labels, pack: { ...labels.pack, expectedDocuments } }).success,
      ).toBe(false);
    }
  });

  test("the pack is synthetic and NC, so a hosted model may read it (A1)", () => {
    expect(
      EvalLabels.safeParse({ ...labels, pack: { ...labels.pack, classification: "OS" } }).success,
    ).toBe(false);
    expect(
      EvalLabels.safeParse({ ...labels, pack: { ...labels.pack, synthetic: false } }).success,
    ).toBe(false);
  });
});
