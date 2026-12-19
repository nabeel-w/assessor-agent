/** @aa/ui: Ink components: the review screen and the interactive app (`aa tui`). */
export type { ReviewScreenProps } from "#src/review/ReviewScreen.tsx";
export { type ScreenStreams, showReviewScreen } from "#src/review/show.tsx";
export type {
  DecideHandler,
  DecisionRequest,
  DetailsHandler,
  DetailsRequest,
  ReviewEvidence,
  ReviewItem,
} from "#src/review/types.ts";
export {
  actionText,
  prepare,
  type Submitted,
  slashMatches,
  submitted,
} from "#src/shell/commands.ts";
export { KEYMAP, type KeyHelp, type KeySection } from "#src/shell/copy.ts";
export { MAX_INPUT_CHARS, Shell, type ShellProps } from "#src/shell/Shell.tsx";
export { showShell } from "#src/shell/show.tsx";
export { createShellStore, emptyState, MAX_ENTRIES, type ShellStore } from "#src/shell/store.ts";
export type * from "#src/shell/types.ts";
