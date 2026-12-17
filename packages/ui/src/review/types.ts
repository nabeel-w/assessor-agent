import type {
  AssessmentOutcome,
  Control,
  Decision,
  DecisionAction,
  IsmId,
  Proposal,
  ProposalId,
  Result,
} from "@aa/core";

/**
 * What the review screen shows and hands back (P5-T5, FR-30, FR-31). The screen is pure: the CLI
 * loads these from the engagement and records what the assessor does through `onDecide`.
 */

/** One evidence chunk a proposal cites: its file, its text and the cited ranges in it. */
export interface ReviewEvidence {
  readonly file: string;
  /** The chunk's text, made safe for a terminal by the CLI (one character for one). */
  readonly text: string;
  /** UTF-16 offsets into `text`, end exclusive, as the guards verified them. */
  readonly spans: readonly { readonly start: number; readonly end: number }[];
}

/** One control in the review queue: its newest proposal and its current decision, if any. */
export interface ReviewItem {
  readonly control: Pick<Control, "ismId" | "statement">;
  readonly proposal?: Proposal | undefined;
  readonly decision?: Decision | undefined;
  readonly evidence: readonly ReviewEvidence[];
}

/** What the assessor asked for on one control; the CLI adds who decided. */
export interface DecisionRequest {
  readonly ismId: IsmId;
  readonly proposalId?: ProposalId | undefined;
  readonly action: DecisionAction;
  readonly outcome?: AssessmentOutcome | undefined;
  readonly reason?: string | undefined;
}

/** Records a decision: the stored decision, or why it was refused. */
export type DecideHandler = (request: DecisionRequest) => Promise<Result<Decision>>;
