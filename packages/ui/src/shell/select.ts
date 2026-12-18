import { clamp, listWindow } from "#src/review/window.ts";
import { type EditorKey, type EditorState, EMPTY_EDITOR, editKey } from "#src/shell/editor.ts";
import { fuzzyFilter } from "#src/shell/fuzzy.ts";

/**
 * A filterable list, as the command palette and every dropdown use it (P12): type to narrow it
 * (fuzzy), Up and Down (or Ctrl-P and Ctrl-N) to move, PgUp and PgDn by a page, Enter to pick.
 * Pure: the component draws `visible` from `top` to the window's end.
 */
export interface SelectState<T> {
  readonly items: readonly T[];
  readonly filter: EditorState;
  readonly visible: readonly T[];
  readonly cursor: number;
  readonly top: number;
  readonly height: number;
}

/** What a key did: a new state, a pick, a cancel, or nothing the list uses. */
export type SelectStep<T> =
  | { readonly kind: "state"; readonly state: SelectState<T> }
  | { readonly kind: "pick"; readonly item: T }
  | { readonly kind: "cancel" };

export interface SelectKey extends EditorKey {
  readonly up?: boolean;
  readonly down?: boolean;
  readonly pageUp?: boolean;
  readonly pageDown?: boolean;
  readonly enter?: boolean;
  readonly escape?: boolean;
  readonly tab?: boolean;
}

function windowed<T>(state: Omit<SelectState<T>, "top"> & { top: number }): SelectState<T> {
  const cursor = clamp(state.cursor, 0, Math.max(0, state.visible.length - 1));
  const { top } = listWindow(state.visible.length, cursor, state.height, state.top);
  return { ...state, cursor, top };
}

/** A list over `items`, the cursor on the first for which `isInitial` is true. */
export function selectState<T>(
  items: readonly T[],
  height: number,
  isInitial: (item: T) => boolean = () => false,
): SelectState<T> {
  const cursor = Math.max(0, items.findIndex(isInitial));
  return windowed({ items, filter: EMPTY_EDITOR, visible: items, cursor, top: 0, height });
}

/** The same list `height` rows tall, such as after the terminal is resized. */
export const resizedSelect = <T>(state: SelectState<T>, height: number): SelectState<T> =>
  windowed({ ...state, height: Math.max(1, height) });

/** The item under the cursor, if the filter left any. */
export const selected = <T>(state: SelectState<T>): T | undefined => state.visible[state.cursor];

/** The list after `key`; `textOf` gives each item's text for the filter. */
export function selectKey<T>(
  state: SelectState<T>,
  key: SelectKey,
  textOf: (item: T) => string,
): SelectStep<T> {
  const move = (cursor: number): SelectStep<T> => ({
    kind: "state",
    state: windowed({ ...state, cursor }),
  });
  if (key.escape) return { kind: "cancel" };
  if (key.enter || key.tab) {
    const item = selected(state);
    return item === undefined ? { kind: "state", state } : { kind: "pick", item };
  }
  if (key.up || (key.ctrl && key.input === "p")) return move(state.cursor - 1);
  if (key.down || (key.ctrl && key.input === "n")) return move(state.cursor + 1);
  if (key.pageUp) return move(state.cursor - state.height);
  if (key.pageDown) return move(state.cursor + state.height);
  const filter = editKey(state.filter, key, 200);
  if (filter === state.filter) return { kind: "state", state };
  const visible = fuzzyFilter(state.items, filter.text, textOf);
  return { kind: "state", state: windowed({ ...state, filter, visible, cursor: 0, top: 0 }) };
}
