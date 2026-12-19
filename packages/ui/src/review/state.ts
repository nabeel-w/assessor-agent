import type { AssessmentOutcome, ControlDetails, Decision, DecisionAction } from "@aa/core";
import type { DetailsForm } from "#src/review/details-form.ts";
import { filterItems, NO_FILTER, type ReviewFilter } from "#src/review/filter.ts";
import { ACTION_DONE } from "#src/review/labels.ts";
import type { DecisionRequest, DetailsRequest, ReviewItem } from "#src/review/types.ts";
import { clamp, listWindow } from "#src/review/window.ts";

/**
 * The review screen's state and its pure transitions (P5-T5). The Ink component only draws a
 * state and feeds key presses in; every rule of the screen is here, so it is tested without a
 * terminal.
 */

/** What the keyboard is doing: moving through the list, or one step of a decision. */
export type Mode =
  | { readonly kind: "browse" }
  | { readonly kind: "help" }
  /** Choosing the outcome of an edit or a reject; `choice` indexes the outcomes. */
  | { readonly kind: "outcome"; readonly action: "edit" | "reject"; readonly choice: number }
  /** Typing the reason; an edit and a reject must have one. */
  | {
      readonly kind: "reason";
      readonly action: DecisionAction;
      readonly outcome: AssessmentOutcome;
      readonly text: string;
    }
  /** Filling in the control's details, one field at a time (#172, #173). */
  | DetailsForm
  /** A decision or details are being recorded; keys wait. */
  | { readonly kind: "saving" };

export interface ReviewState {
  readonly items: readonly ReviewItem[];
  readonly filter: ReviewFilter;
  /** Indices into `items` of the rows that pass the filter. */
  readonly visible: readonly number[];
  /** The selected row, as a position in `visible`. */
  readonly cursor: number;
  /** The first list row drawn. */
  readonly top: number;
  /** How many list rows fit. */
  readonly height: number;
  /** The first evidence line drawn. */
  readonly evidenceTop: number;
  readonly mode: Mode;
  /** A one-line note for the assessor: what was recorded, or why not. */
  readonly message?: string | undefined;
}

/** A key press, as the screen reads it; letters are ASCII, so every terminal can type them. */
export interface KeyPress {
  readonly input: string;
  readonly up?: boolean;
  readonly down?: boolean;
  readonly pageUp?: boolean;
  readonly pageDown?: boolean;
  readonly home?: boolean;
  readonly end?: boolean;
  readonly enter?: boolean;
  readonly escape?: boolean;
  readonly backspace?: boolean;
}

/** What the screen must do after a transition. */
export type Intent =
  | { readonly kind: "decide"; readonly request: DecisionRequest }
  | { readonly kind: "details"; readonly request: DetailsRequest }
  | { readonly kind: "quit" };

export interface Step {
  readonly state: ReviewState;
  readonly intent?: Intent | undefined;
}

export const BROWSE: Mode = { kind: "browse" };

export function initialState(items: readonly ReviewItem[], height: number): ReviewState {
  const visible = filterItems(items, NO_FILTER);
  const base = { items, filter: NO_FILTER, visible, cursor: 0, top: 0, height, evidenceTop: 0 };
  return { ...base, mode: BROWSE };
}

/** The selected item, if any row passes the filter. */
export const selectedItem = (state: ReviewState): ReviewItem | undefined => {
  const index = state.visible[state.cursor];
  return index === undefined ? undefined : state.items[index];
};

/** The state with the cursor at `cursor` (clamped) and the window following it. */
export function moveTo(state: ReviewState, cursor: number): ReviewState {
  const next = clamp(cursor, 0, state.visible.length - 1);
  const { top } = listWindow(state.visible.length, next, state.height, state.top);
  const evidenceTop = next === state.cursor ? state.evidenceTop : 0;
  return { ...state, cursor: next, top, evidenceTop };
}

/**
 * The state with `items` and `filter`, the selection kept on the same control when it still
 * passes, else at the same position.
 */
export function refilter(
  state: ReviewState,
  items: readonly ReviewItem[],
  filter: ReviewFilter,
): ReviewState {
  const selected = state.visible[state.cursor];
  const visible = filterItems(items, filter);
  const kept = selected === undefined ? -1 : visible.indexOf(selected);
  const cursor = kept === -1 ? state.cursor : kept;
  const moved = moveTo({ ...state, items, filter, visible, cursor: -1 }, cursor);
  return kept === -1 ? moved : { ...moved, evidenceTop: state.evidenceTop };
}

export const resized = (state: ReviewState, height: number): ReviewState =>
  moveTo({ ...state, height: Math.max(1, height) }, state.cursor);

/** A decision was recorded: the control shows it, and the list is filtered again. */
export function decided(state: ReviewState, decision: Decision): ReviewState {
  const items = state.items.map((item) =>
    item.control.ismId === decision.ismId ? { ...item, decision } : item,
  );
  const message = `${decision.ismId}: ${ACTION_DONE[decision.action]}, ${decision.outcome}`;
  return { ...refilter(state, items, state.filter), mode: BROWSE, message };
}

/** A control's details were recorded: the control shows them. */
export function detailed(state: ReviewState, details: ControlDetails): ReviewState {
  const items = state.items.map((item) =>
    item.control.ismId === details.ismId ? { ...item, details } : item,
  );
  return { ...state, items, mode: BROWSE, message: `${details.ismId}: details recorded` };
}

/** A decision was refused: nothing changed, and the screen says why. */
export const refused = (state: ReviewState, message: string): ReviewState => ({
  ...state,
  mode: BROWSE,
  message,
});
