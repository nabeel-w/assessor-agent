import { AssessmentOutcome } from "@aa/core";
import { Box, type Key, Text, useApp, useInput, useWindowSize } from "ink";
import { useEffect, useRef, useState } from "react";
import { ControlList } from "#src/review/ControlList.tsx";
import { DetailPane, HelpPane } from "#src/review/DetailPane.tsx";
import { detailsPrompt } from "#src/review/details-form.ts";
import { pressKey } from "#src/review/keys.ts";
import {
  decided,
  detailed,
  initialState,
  type KeyPress,
  type Mode,
  type ReviewState,
  refused,
  resized,
  selectedItem,
} from "#src/review/state.ts";
import type { DecideHandler, DetailsHandler, ReviewItem } from "#src/review/types.ts";

/** Rows the screen uses besides the list: the header, the message and the key line. */
const CHROME_ROWS = 3;
/** The narrowest list column. */
const MIN_LIST_WIDTH = 30;
const LIST_WIDTH = 44;

export interface ReviewScreenProps {
  /** The header's first words, such as the engagement's id. */
  readonly title: string;
  readonly items: readonly ReviewItem[];
  /** False with NO_COLOR or without a colour terminal: no colour or inverse at all. */
  readonly color: boolean;
  readonly onDecide: DecideHandler;
  /** Records a control's details (#172, #173). */
  readonly onDetails: DetailsHandler;
  /** Called on every key, so the idle lock's wait starts again. */
  readonly onActivity?: () => void;
  /** Aborted when the engagement locks (the idle lock fired): the screen then closes. */
  readonly locked?: AbortSignal;
  /**
   * Called in place of ending the app when the assessor quits or the engagement locks, so the
   * screen can be shown inside the interactive app (`aa tui`) and hand back to it.
   */
  readonly onQuit?: () => void;
}

/** Ink's key, as the screen's pure key handling reads it. */
export const keyPressOf = (input: string, key: Key): KeyPress => ({
  input,
  up: key.upArrow,
  down: key.downArrow,
  pageUp: key.pageUp,
  pageDown: key.pageDown,
  home: key.home,
  end: key.end,
  enter: key.return,
  escape: key.escape,
  // Many terminals send DEL (0x7f) for Backspace, which Ink reads as delete.
  backspace: key.backspace || key.delete,
});

const OUTCOMES = AssessmentOutcome.options;

/** The bottom line: what the keys do now. */
function keyLine(mode: Mode): string {
  switch (mode.kind) {
    case "browse":
      return "a accept  e edit  r reject  d details  f status  o outcome  [ ] evidence  ? help  q quit";
    case "help":
      return "Any key returns to the list";
    case "outcome": {
      const chosen = `${mode.choice + 1} ${OUTCOMES[mode.choice] ?? ""}`;
      const choices = OUTCOMES.map((o, i) => `${i + 1} ${o}`).join("  ");
      return `${mode.action} outcome: [${chosen}] (Up/Down or 1-${OUTCOMES.length}, Enter, Esc)  ${choices}`;
    }
    case "reason":
      return `Justification (required; Enter saves, Esc cancels): ${mode.text}_`;
    case "details":
      return detailsPrompt(mode);
    case "saving":
      return "Recording...";
  }
}

function header(title: string, state: ReviewState): string {
  const { status, outcome } = state.filter;
  const position = state.visible.length === 0 ? 0 : state.cursor + 1;
  const count = `${position}/${state.visible.length} of ${state.items.length}`;
  return `aa review ${title}  filter: ${status}, outcome: ${outcome}  ${count}`;
}

/**
 * The review screen (P5-T5, FR-30, FR-31): the control list on the left, the selected control's
 * proposal, decision, details and highlighted evidence on the right. Every accept, edit and
 * reject goes to `onDecide` and every details form to `onDetails`, which record them; the screen
 * only shows what was recorded.
 */
export function ReviewScreen({
  title,
  items,
  color,
  onDecide,
  onDetails,
  onActivity,
  locked,
  onQuit,
}: ReviewScreenProps) {
  const app = useApp();
  const exit = onQuit ?? app.exit;
  const { rows, columns } = useWindowSize();
  const height = Math.max(3, rows - CHROME_ROWS);
  const [state, setState] = useState(() => initialState(items, height));
  const current = useRef(state);
  const apply = (next: ReviewState) => {
    current.current = next;
    setState(next);
  };

  useEffect(() => {
    if (current.current.height !== height) apply(resized(current.current, height));
  });

  useEffect(() => {
    if (locked === undefined) return;
    if (locked.aborted) return void exit();
    const close = () => exit();
    locked.addEventListener("abort", close, { once: true });
    return () => locked.removeEventListener("abort", close);
  }, [locked, exit]);

  useInput((input, key) => {
    onActivity?.();
    const step = pressKey(current.current, keyPressOf(input, key));
    apply(step.state);
    if (step.intent?.kind === "quit") exit();
    if (step.intent?.kind === "decide") {
      void onDecide(step.intent.request).then((result) =>
        apply(
          result.ok
            ? decided(current.current, result.value)
            : refused(current.current, result.error.message),
        ),
      );
    }
    if (step.intent?.kind === "details") {
      void onDetails(step.intent.request).then((result) =>
        apply(
          result.ok
            ? detailed(current.current, result.value)
            : refused(current.current, result.error.message),
        ),
      );
    }
  });

  const listWidth = Math.max(MIN_LIST_WIDTH, Math.min(LIST_WIDTH, Math.floor(columns / 2)));
  const pane =
    state.mode.kind === "help" ? (
      <HelpPane height={state.height} />
    ) : (
      <DetailPane
        item={selectedItem(state)}
        evidenceTop={state.evidenceTop}
        height={state.height}
        color={color}
      />
    );
  return (
    <Box flexDirection="column" width={columns}>
      <Text bold={color} wrap="truncate-end">
        {header(title, state)}
      </Text>
      <Box flexDirection="row" height={state.height}>
        <ControlList state={state} width={listWidth} color={color} />
        {pane}
      </Box>
      <Text wrap="truncate-end">{state.message ?? " "}</Text>
      <Text wrap="truncate-end">{keyLine(state.mode)}</Text>
    </Box>
  );
}
