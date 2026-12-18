import { Text } from "ink";
import type { EditorState } from "#src/shell/editor.ts";
import { styleOf } from "#src/shell/theme.tsx";

/** The mask character of a passphrase or key field: one per character typed, never the text. */
export const MASK = "•";

/**
 * The characters in view of a line `width` columns wide, keeping the cursor visible: the text
 * scrolls sideways once it is longer than the line. Positions are code points, so a pair is one.
 */
export function editorWindow(
  state: EditorState,
  width: number,
  mask: boolean,
): { readonly before: string; readonly at: string; readonly after: string } {
  const chars = Array.from(mask ? MASK.repeat(Array.from(state.text).length) : state.text);
  const cursor = Array.from(state.text.slice(0, state.cursor)).length;
  const room = Math.max(2, width);
  const start = Math.max(0, cursor - room + 1);
  const shown = chars.slice(start, start + room);
  const at = cursor - start;
  return {
    before: shown.slice(0, at).join(""),
    at: shown[at] ?? " ",
    after: shown.slice(at + 1).join(""),
  };
}

export interface EditorLineProps {
  readonly state: EditorState;
  readonly width: number;
  readonly color: boolean;
  readonly mask?: boolean | undefined;
  readonly placeholder?: string | undefined;
  /** False draws no cursor, for a field that is not focused. */
  readonly focused?: boolean | undefined;
}

/** One editable line with its cursor (inverse, or `_` without colour). */
export function EditorLine({ state, width, color, mask, placeholder, focused }: EditorLineProps) {
  const active = focused !== false;
  if (state.text === "" && placeholder !== undefined) {
    return (
      <Text wrap="truncate-end">
        {active && <Text inverse={color}>{color ? " " : "_"}</Text>}
        <Text {...styleOf(color, "muted")}>{placeholder}</Text>
      </Text>
    );
  }
  const view = editorWindow(state, width - 1, mask === true);
  if (!active) return <Text wrap="truncate-end">{view.before + view.at + view.after}</Text>;
  return (
    <Text wrap="truncate-end">
      {view.before}
      {color ? <Text inverse>{view.at}</Text> : <Text>{view.at === " " ? "_" : view.at}</Text>}
      {view.after}
    </Text>
  );
}
