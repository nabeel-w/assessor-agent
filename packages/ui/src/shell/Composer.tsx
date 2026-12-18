import { Box, Text } from "ink";
import { Panel } from "#src/shell/DialogView.tsx";
import { EditorLine } from "#src/shell/EditorLine.tsx";
import type { EditorState } from "#src/shell/editor.ts";
import { SelectView } from "#src/shell/SelectView.tsx";
import type { SelectState } from "#src/shell/select.ts";
import { borderOf, selectedStyle, styleOf } from "#src/shell/theme.tsx";
import type { ActionSpec } from "#src/shell/types.ts";

/** The input box: the slash commands that match what is typed, above a bordered line. */
export function Composer(props: {
  readonly editor: EditorState;
  readonly placeholder: string;
  readonly width: number;
  readonly color: boolean;
  readonly matches: readonly ActionSpec[];
  readonly cursor: number;
}) {
  const { color, width } = props;
  return (
    <Box flexDirection="column">
      {props.matches.length > 0 && (
        <Box flexDirection="column" paddingX={2}>
          {props.matches.map((action, i) => {
            const on = i === props.cursor;
            return (
              <Text key={action.id} wrap="truncate-end">
                <Text {...styleOf(color, "accent", { bold: on })} {...selectedStyle(color, on)}>
                  {`${on && !color ? ">" : " "}/${action.slash}`.padEnd(16)}
                </Text>
                <Text {...styleOf(color, on ? "plain" : "muted")}>{` ${action.title}`}</Text>
              </Text>
            );
          })}
          <Text {...styleOf(color, "muted")}>{"  ↑↓ choose · Tab complete · Enter run"}</Text>
        </Box>
      )}
      <Box borderStyle="round" {...borderOf(color, "accent")} paddingX={1} width={width}>
        <Text {...styleOf(color, "accent", { bold: true })}>{"› "}</Text>
        <EditorLine
          state={props.editor}
          width={width - 6}
          color={color}
          placeholder={props.placeholder}
        />
      </Box>
    </Box>
  );
}

/** The command palette: every action, fuzzy-filtered, with its group and shortcut. */
export function Palette(props: {
  readonly list: SelectState<ActionSpec>;
  readonly width: number;
  readonly color: boolean;
}) {
  return (
    <Panel
      title="Commands"
      color={props.color}
      width={props.width}
      keys="type to search · ↑↓ move · Enter run · Esc close"
    >
      <SelectView
        state={props.list}
        rowOf={(action) => ({
          label: action.title,
          hint: [
            action.group,
            action.slash === undefined ? "" : `/${action.slash}`,
            action.shortcut,
          ]
            .filter((part) => part !== undefined && part !== "")
            .join(" · "),
        })}
        width={props.width - 4}
        color={props.color}
        filterPlaceholder="Search commands"
      />
    </Panel>
  );
}
