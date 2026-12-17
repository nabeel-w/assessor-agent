import { AssessmentOutcome } from "@aa/core";
import type { ReviewItem } from "#src/review/types.ts";

/** The status filters, in the order `f` cycles through them. */
export const STATUS_FILTERS = [
  "all",
  "undecided",
  "needs-assessor",
  "new-suggestion",
  "decided",
] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** The outcome filters, in the order `o` cycles through them. */
export const OUTCOME_FILTERS = ["any", ...AssessmentOutcome.options] as const;
export type OutcomeFilter = (typeof OUTCOME_FILTERS)[number];

export interface ReviewFilter {
  readonly status: StatusFilter;
  readonly outcome: OutcomeFilter;
}

export const NO_FILTER: ReviewFilter = { status: "all", outcome: "any" };

/**
 * FR-31: the newest proposal came after the current decision (ids are UUIDv7, so creation order),
 * so it is shown beside the decision as a suggestion; the decision still counts.
 */
export const hasNewSuggestion = ({ proposal, decision }: ReviewItem): boolean =>
  proposal !== undefined &&
  decision !== undefined &&
  proposal.id !== decision.proposalId &&
  (proposal.id as string) > (decision.id as string);

/** Undecided, and the agent had nothing it could stand behind: no proposal, or one not proposed. */
export const needsAssessor = ({ proposal, decision }: ReviewItem): boolean =>
  decision === undefined && proposal?.status !== "proposed";

/** The outcome the row shows: the assessor's when decided, else the proposal's. */
export const shownOutcome = ({ proposal, decision }: ReviewItem): AssessmentOutcome | undefined =>
  decision?.outcome ?? proposal?.outcome;

const STATUS_TESTS: Record<StatusFilter, (item: ReviewItem) => boolean> = {
  all: () => true,
  undecided: (item) => item.decision === undefined,
  "needs-assessor": needsAssessor,
  "new-suggestion": hasNewSuggestion,
  decided: (item) => item.decision !== undefined,
};

export const matchesFilter = (item: ReviewItem, filter: ReviewFilter): boolean =>
  STATUS_TESTS[filter.status](item) &&
  (filter.outcome === "any" || shownOutcome(item) === filter.outcome);

/** The indices of the items that pass the filter, in queue order. */
export function filterItems(items: readonly ReviewItem[], filter: ReviewFilter): number[] {
  const out: number[] = [];
  items.forEach((item, index) => {
    if (matchesFilter(item, filter)) out.push(index);
  });
  return out;
}

/** The value after `current` in `values`, wrapping round. */
export const cycle = <T>(values: readonly T[], current: T): T =>
  values[(values.indexOf(current) + 1) % values.length] as T;
