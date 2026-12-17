import { AssessorName, aaError, err, map, ok, type Result } from "@aa/core";
import { recordDecision } from "@aa/memory";
import type { ReviewScreenProps } from "@aa/ui";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { contextOf } from "#src/memory/run.ts";
import type { CommandDeps } from "#src/program.ts";
import { reviewItems } from "#src/review/load.ts";
import { shouldUseColor } from "#src/terminal.ts";

/** Where the review screen is drawn; tests script the assessor's actions. */
export interface ReviewTerminal {
  /** True when stdin and stdout are both terminals: the screen needs keys and a screen. */
  readonly interactive: boolean;
  /** Shows the screen until the assessor quits. */
  show(props: ReviewScreenProps): Promise<void>;
}

/** What `aa review` reports when the assessor quits. */
export interface ReviewSummary {
  readonly engagementId: string;
  readonly controls: number;
  readonly decisions: number;
}

export const NEEDS_TERMINAL = aaError(
  "USER_INVALID_ARGUMENT",
  "aa review is interactive and needs a terminal for input and output; it has no --json output. Use aa map --json to read the proposals",
);

const BAD_NAME = aaError(
  "USER_INVALID_ARGUMENT",
  "Give the assessor's name on one line, up to 200 characters",
);

/** The assessor's name, checked as a decision stores it. */
export const assessorName = (name: string): Result<string> => {
  const parsed = AssessorName.safeParse(name);
  return parsed.success ? ok(parsed.data) : err(BAD_NAME);
};

/**
 * `aa review` on an open engagement: loads the queue, shows the screen, and records each
 * accept, edit and reject as the assessor's decision and a memory item (FR-30, FR-31), audited
 * as the assessor's.
 */
export async function runReview(
  opened: OpenEngagement,
  deps: CommandDeps,
  assessor: string,
): Promise<Result<ReviewSummary>> {
  const items = await reviewItems(opened, deps);
  if (!items.ok) return items;
  const context = contextOf(opened, deps.clock);
  let decisions = 0;
  const { reviewTerminal: terminal } = deps;
  await terminal.show({
    title: opened.store.engagementId,
    items: items.value,
    color: shouldUseColor(deps.env, terminal.interactive),
    onDecide: async (request) => {
      const recorded = await recordDecision(context, { ...request, assessor });
      if (recorded.ok) decisions += 1;
      return map(recorded, (value) => value.decision);
    },
  });
  return ok({ engagementId: opened.store.engagementId, controls: items.value.length, decisions });
}

export const renderReviewText = ({ decisions, controls }: ReviewSummary): string =>
  `Recorded ${decisions} decision${decisions === 1 ? "" : "s"} on ${controls} controls in scope.\n`;
