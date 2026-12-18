import type { Key } from "ink";
import type { FormKey } from "#src/shell/form.ts";
import type { SelectKey } from "#src/shell/select.ts";

/** Every key the app's pure handlers read, from one Ink key press. */
export type AppKey = SelectKey & FormKey;

/** Ink's key, as the app's pure handlers read it. */
export const appKeyOf = (input: string, key: Key): AppKey => ({
  input,
  up: key.upArrow,
  down: key.downArrow,
  left: key.leftArrow,
  right: key.rightArrow,
  pageUp: key.pageUp,
  pageDown: key.pageDown,
  home: key.home,
  end: key.end,
  enter: key.return,
  escape: key.escape,
  tab: key.tab,
  shift: key.shift,
  ctrl: key.ctrl,
  meta: key.meta,
  // Many terminals send DEL (0x7f) for Backspace, which Ink can read as delete.
  backspace: key.backspace || key.delete,
});
