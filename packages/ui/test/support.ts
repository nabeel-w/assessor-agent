import {
  type AssessmentOutcome,
  ChunkId,
  Decision,
  DecisionId,
  type IsmId,
  Proposal,
  ProposalId,
  type ProposalStatus,
} from "@aa/core";
import type { ReviewItem } from "#src/review/types.ts";

/** Synthetic review items for the screen's tests (guardrail 6: no client data). */

export const ismIdOf = (n: number): IsmId => `ISM-${String(n).padStart(4, "0")}` as IsmId;

export const EVIDENCE_TEXT = "Line one of the synthetic policy.\nAccess is reviewed every quarter.";
/** "Access is reviewed" in `EVIDENCE_TEXT`. */
export const CITED = { start: 34, end: 52 };

export function proposalFor(
  ismId: IsmId,
  status: ProposalStatus = "proposed",
  outcome: AssessmentOutcome | undefined = "Effective",
): Proposal {
  const chunkId = ChunkId.generate();
  const drafted = status !== "failed";
  return Proposal.parse({
    id: ProposalId.generate(),
    ismId,
    status,
    ...(drafted && outcome !== undefined && { outcome, evidenceQuality: "Good" }),
    ...(drafted && { rationale: "The synthetic policy says so." }),
    citations: drafted ? [{ chunkId, ...CITED, quote: "Access is reviewed" }] : [],
    guards: [],
    tools: [],
    memoryItemIds: [],
    model: "synthetic-model",
    promptVersion: "propose@1",
    createdAt: "2026-12-17T00:00:00Z",
  });
}

export function decisionFor(item: ReviewItem, outcome: AssessmentOutcome = "Effective"): Decision {
  return Decision.parse({
    id: DecisionId.generate(),
    ismId: item.control.ismId,
    ...(item.proposal && { proposalId: item.proposal.id }),
    action: item.proposal ? "accept" : "edit",
    outcome,
    assessor: "Synthetic Assessor",
    at: "2026-12-17T01:00:00Z",
  });
}

export function itemFor(n: number, status: ProposalStatus | "none" = "proposed"): ReviewItem {
  const ismId = ismIdOf(n);
  const proposal = status === "none" ? undefined : proposalFor(ismId, status);
  const evidence = proposal?.citations.length
    ? [{ file: "policies/access.md", text: EVIDENCE_TEXT, spans: [CITED] }]
    : [];
  return { control: { ismId, statement: `Synthetic control statement ${n}.` }, proposal, evidence };
}

/** `count` proposed controls, ISM-0001 upwards. */
export const queueOf = (count: number): ReviewItem[] =>
  Array.from({ length: count }, (_, i) => itemFor(i + 1));
