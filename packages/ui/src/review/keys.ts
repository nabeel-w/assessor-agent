import { AssessmentOutcome, MAX_MEMORY_TEXT_CHARS, terminalText } from "@aa/core";
import {
  type DetailsForm,
  detailsRequest,
  pressFormKey,
  startDetails,
} from "#src/review/details-form.ts";
import { evidenceLines } from "#src/review/evidence.ts";
import { cycle, OUTCOME_FILTERS, STATUS_FILTERS, shownOutcome } from "#src/review/filter.ts";
import {
  BROWSE,
  type KeyPress,
  type Mode,
  moveTo,
  type ReviewState,
  refilter,
  type Step,
  selectedItem,
} from "#src/review/state.ts";
import { clamp } from "#src/review/window.ts";

/**
 * Key handling for the review screen (P5-T5): keyboard only, every binding an ASCII letter or a
 * key every terminal sends (arrows, Page Up and Down, Home, End, Enter, Esc, Backspace), so it
 * works the same in Windows Terminal and macOS Terminal.
 */

const OUTCOMES = AssessmentOutcome.options;

/** The bindings, as the help line and the help screen show them. */
export const KEY_HELP = [
  ["Up/Down j/k", "move"],
  ["PgUp/PgDn", "page"],
  ["Home/End g/G", "first/last"],
  ["a", "accept the proposal"],
  ["e", "edit: set your outcome"],
  ["r", "reject, with a reason"],
  ["d", "details: implementation, responsibility, methods, remediation"],
  ["f", "filter by status"],
  ["o", "filter by outcome"],
  ["[ ]", "scroll the evidence"],
  ["?", "help"],
  ["q", "quit"],
] as const;

const NOTHING_TO_ACCEPT = "Nothing to accept: there is no proposed outcome. Press e to set one";
const NOTHING_TO_REJECT = "Nothing to reject: there is no proposal. Press e to set an outcome";
const REASON_NEEDED = "Every outcome needs a written justification: type why, then press Enter";

const withMode = (state: ReviewState, mode: Mode, message?: string): Step => ({
  state: { ...state, mode, message },
});

/** `a`, `e` or `r` on the selected control. */
function startDecision(state: ReviewState, input: "a" | "e" | "r"): Step {
  const item = selectedItem(state);
  if (item === undefined) return { state };
  const { proposal } = item;
  if (input === "a") {
    if (proposal?.outcome === undefined) return withMode(state, BROWSE, NOTHING_TO_ACCEPT);
    const request = {
      ismId: item.control.ismId,
      proposalId: proposal.id,
      action: "accept" as const,
    };
    return {
      state: { ...state, mode: { kind: "saving" }, message: undefined },
      intent: { kind: "decide", request },
    };
  }
  if (input === "r" && proposal === undefined) return withMode(state, BROWSE, NOTHING_TO_REJECT);
  const current = shownOutcome(item);
  const choice = current === undefined ? 0 : OUTCOMES.indexOf(current);
  return withMode(state, { kind: "outcome", action: input === "e" ? "edit" : "reject", choice });
}

/** Moves through the list: arrows, j/k, pages, first and last. */
function navigate(state: ReviewState, key: KeyPress): ReviewState | undefined {
  const page = Math.max(1, state.height - 1);
  if (key.up || key.input === "k") return moveTo(state, state.cursor - 1);
  if (key.down || key.input === "j") return moveTo(state, state.cursor + 1);
  if (key.pageUp) return moveTo(state, state.cursor - page);
  if (key.pageDown) return moveTo(state, state.cursor + page);
  if (key.home || key.input === "g") return moveTo(state, 0);
  if (key.end || key.input === "G") return moveTo(state, state.visible.length - 1);
  return undefined;
}

function scrollEvidence(state: ReviewState, by: number): ReviewState {
  const lines = evidenceLines(selectedItem(state)).length;
  return { ...state, evidenceTop: clamp(state.evidenceTop + by, 0, lines - 1) };
}

function browse(state: ReviewState, key: KeyPress): Step {
  const moved = navigate(state, key);
  if (moved !== undefined) return { state: { ...moved, message: undefined } };
  const { input } = key;
  if (input === "a" || input === "e" || input === "r") return startDecision(state, input);
  if (input === "d") {
    const item = selectedItem(state);
    return item === undefined ? { state } : withMode(state, startDetails(item));
  }
  if (input === "f" || input === "o") {
    const { status, outcome } = state.filter;
    const filter =
      input === "f"
        ? { status: cycle(STATUS_FILTERS, status), outcome }
        : { status, outcome: cycle(OUTCOME_FILTERS, outcome) };
    return { state: { ...refilter(state, state.items, filter), message: undefined } };
  }
  if (input === "[" || input === "]")
    return { state: scrollEvidence(state, input === "[" ? -1 : 1) };
  if (input === "?") return withMode(state, { kind: "help" });
  if (input === "q") return { state, intent: { kind: "quit" } };
  return { state };
}

function chooseOutcome(
  state: ReviewState,
  mode: Extract<Mode, { kind: "outcome" }>,
  key: KeyPress,
): Step {
  const digit = Number.parseInt(key.input, 10);
  if (digit >= 1 && digit <= OUTCOMES.length)
    return withMode(state, { ...mode, choice: digit - 1 });
  const step = key.up || key.input === "k" ? -1 : key.down || key.input === "j" ? 1 : 0;
  if (step !== 0) {
    const choice = (mode.choice + step + OUTCOMES.length) % OUTCOMES.length;
    return withMode(state, { ...mode, choice });
  }
  if (!key.enter) return { state };
  const outcome = OUTCOMES[mode.choice] ?? "Not assessed";
  return withMode(state, { kind: "reason", action: mode.action, outcome, text: "" });
}

/** Typed or pasted text, each terminal control or line break made a space. */
const printable = (input: string) => terminalText(input).replaceAll("\n", " ");

function typeReason(
  state: ReviewState,
  mode: Extract<Mode, { kind: "reason" }>,
  key: KeyPress,
): Step {
  if (key.backspace) return withMode(state, { ...mode, text: mode.text.slice(0, -1) });
  if (!key.enter) {
    const text = (mode.text + printable(key.input)).slice(0, MAX_MEMORY_TEXT_CHARS);
    return withMode(state, { ...mode, text });
  }
  const reason = mode.text.trim();
  if (mode.action !== "accept" && reason === "") return withMode(state, mode, REASON_NEEDED);
  const item = selectedItem(state);
  if (item === undefined) return withMode(state, BROWSE);
  const request = {
    ismId: item.control.ismId,
    proposalId: item.proposal?.id,
    action: mode.action,
    outcome: mode.outcome,
    ...(reason !== "" && { reason }),
  };
  return {
    state: { ...state, mode: { kind: "saving" }, message: undefined },
    intent: { kind: "decide", request },
  };
}

/** A key on the details form: the next field, a note, or the request to record. */
function fillDetails(state: ReviewState, form: DetailsForm, key: KeyPress): Step {
  const step = pressFormKey(form, key);
  if (step.kind === "form") return withMode(state, step.form, step.message);
  const item = selectedItem(state);
  if (item === undefined) return withMode(state, BROWSE);
  return {
    state: { ...state, mode: { kind: "saving" }, message: undefined },
    intent: { kind: "details", request: detailsRequest(item, step.draft) },
  };
}

/** One key press: the next state, and what the screen must do. */
export function pressKey(state: ReviewState, key: KeyPress): Step {
  const { mode } = state;
  if (mode.kind === "saving") return { state };
  if (key.escape && mode.kind !== "browse") return withMode(state, BROWSE, "Cancelled");
  switch (mode.kind) {
    case "browse":
      return browse(state, key);
    case "help":
      return withMode(state, BROWSE);
    case "outcome":
      return chooseOutcome(state, mode, key);
    case "reason":
      return typeReason(state, mode, key);
    case "details":
      return fillDetails(state, mode, key);
  }
}
