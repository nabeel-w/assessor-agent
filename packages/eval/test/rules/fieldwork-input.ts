import {
  type ControlLabel,
  type EvalLabels,
  type InterviewQuestion,
  IsmId,
  type JustificationRequest,
  JustifiedOutcome,
  type Rfi,
  RfiId,
  type RfiStatus,
  type RuleFindingLabel,
} from "@aa/core";
import type { RuleInput } from "@aa/rules";

/**
 * Synthetic fieldwork for the FR-45 to FR-47 golden test. The pack's labels do not cover the RFI
 * log, interview packs or house-style wording: they are built from other rules' output. So this
 * builds that output from the labels instead, as those rules and the agent would hand it on:
 * an RFI for each labelled gap (a missing document, a control the annex omits, a broken
 * reference) and each control the labels leave with no visibility; interview questions for the
 * controls the labels find wanting, to roles this file assigns; and a justification request for
 * each control whose labelled outcome takes house wording. The statuses, dates and roles are
 * invented here and are synthetic.
 */

/** The labelled findings that are gaps an RFI would close. */
const GAP_KINDS: ReadonlySet<string> = new Set([
  "missing-document",
  "not-covered",
  "reference-missing",
  "reference-unsupported",
]);

/** Where each request stands, by its place in the order raised; the rest are open. */
const PROGRESS: readonly { status: RfiStatus; answer?: string; closedAt?: string }[] = [
  { status: "closed", answer: "Answered at the kick-off meeting.", closedAt: "2026-11-20" },
  { status: "answered", answer: "Training records attached." },
];

/** The role to ask about each control the labels find wanting (synthetic). */
const ROLES: Readonly<Record<string, string>> = {
  "ISM-0043": "System owner",
  "ISM-0428": "Administrators",
  "ISM-0430": "Service desk",
  "ISM-0859": "Administrators",
  "ISM-0974": "System owner",
  "ISM-1490": "Administrators",
  "ISM-1507": "System owner",
  "ISM-1647": "System owner",
  "ISM-1690": "Administrators",
};

/** One question two controls share, so the pack merges it (synthetic). */
const SHARED_QUESTION = "Who approves privileged access, and when was it last revalidated?";

const day = (offset: number) => Temporal.PlainDate.from("2026-11-02").add({ days: offset });

/** The controls a gap concerns: the control it names, or those whose label cites its document. */
function gapControls(finding: RuleFindingLabel, controls: readonly ControlLabel[]): string[] {
  if (IsmId.safeParse(finding.subject).success) return [finding.subject];
  const documentId = finding.subject.split(" ")[0] ?? finding.subject;
  return controls
    .filter((control) => control.rationale.includes(documentId))
    .map((control) => control.ismId);
}

function rfis(labels: EvalLabels): Rfi[] {
  const gaps = labels.findings
    .filter((finding) => GAP_KINDS.has(finding.kind))
    .map((finding) => ({
      ismIds: gapControls(finding, labels.controls),
      question: `${finding.subject}: ${finding.detail} Please supply the evidence or explain.`,
    }));
  const unseen = labels.controls
    .filter((control) => control.outcome === "No visibility")
    .map((control) => ({
      ismIds: [control.ismId],
      question: `Please supply evidence for ${control.ismId}: ${control.topic}.`,
    }));
  return [...gaps, ...unseen].map((gap, index) => ({
    id: RfiId.generate(),
    ...gap,
    raisedAt: day(index * 3).toString(),
    due: day(index * 3 + 14).toString(),
    ...(PROGRESS[index] ?? { status: "open" }),
  }));
}

function interviews(labels: EvalLabels): InterviewQuestion[] {
  return labels.controls.flatMap((control) => {
    const role = ROLES[control.ismId];
    if (role === undefined) return [];
    const shared = control.ismId === "ISM-1507" || control.ismId === "ISM-1647";
    return [
      {
        role,
        question: shared ? SHARED_QUESTION : `Please walk us through: ${control.topic}.`,
        ismIds: [control.ismId],
        bring: control.evidence.map((quote) => quote.path),
      },
    ];
  });
}

/** The rationale as a clause: its first letter lower case, its full stop dropped. */
const clause = (rationale: string) =>
  `${rationale.charAt(0).toLowerCase()}${rationale.slice(1)}`.replace(/\.$/, "");

function justificationRequests(labels: EvalLabels): JustificationRequest[] {
  return labels.controls.flatMap((control) => {
    const outcome = JustifiedOutcome.safeParse(control.outcome);
    if (!outcome.success) return [];
    const value = clause(control.rationale);
    return [
      { ismId: control.ismId, outcome: outcome.data, values: { reason: value, alternate: value } },
    ];
  });
}

/** The firm's house style in the test: its own words for Not implemented (synthetic). */
const HOUSE_STYLE = {
  templates: {
    "Not implemented":
      "Not implemented. {control}: {reason}. The system owner has accepted this until {reviewBy}.",
  },
};

/** The pack's fieldwork, as of the pack's assessment date. */
export function fieldworkInput(labels: EvalLabels): RuleInput {
  return {
    documents: [],
    rfiLog: { rfis: rfis(labels), asOf: labels.pack.assessmentDate },
    interviews: interviews(labels),
    justifications: { houseStyle: HOUSE_STYLE, requests: justificationRequests(labels) },
  };
}
