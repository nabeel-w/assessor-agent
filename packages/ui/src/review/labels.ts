import type { DecisionAction } from "@aa/core";
import { hasNewSuggestion, needsAssessor } from "#src/review/filter.ts";
import type { ReviewItem } from "#src/review/types.ts";

/** An action in the past tense, as the screen reports it. */
export const ACTION_DONE: Record<DecisionAction, string> = {
  accept: "accepted",
  edit: "edited",
  reject: "rejected",
};

/** A row's status, in words that need no colour to read. */
export function statusLabel(item: ReviewItem): string {
  if (hasNewSuggestion(item)) return "new suggestion";
  if (item.decision !== undefined) return ACTION_DONE[item.decision.action];
  if (needsAssessor(item)) return "needs assessor";
  return "proposed";
}

/** `text` cut to `width` characters, with `...` where it was cut. */
export function fit(text: string, width: number): string {
  if (width <= 0) return "";
  if (text.length <= width) return text.padEnd(width);
  return width <= 3 ? text.slice(0, width) : `${text.slice(0, width - 3)}...`;
}
