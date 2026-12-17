import { Box, Text } from "ink";
import { shownOutcome } from "#src/review/filter.ts";
import { fit, statusLabel } from "#src/review/labels.ts";
import type { ReviewState } from "#src/review/state.ts";

const ID_WIDTH = 10;
const STATUS_WIDTH = 15;

interface Props {
  readonly state: ReviewState;
  readonly width: number;
  readonly color: boolean;
}

/**
 * The control list, virtualised: only the rows in the window are rendered, so the cost of a key
 * press does not grow with the queue (1,500 controls draw as fast as 20).
 */
export function ControlList({ state, width, color }: Props) {
  const rows = state.visible.slice(state.top, state.top + state.height);
  const outcomeWidth = Math.max(0, width - ID_WIDTH - STATUS_WIDTH - 2);
  return (
    <Box flexDirection="column" width={width} flexShrink={0} height={state.height}>
      {rows.length === 0 && <Text>No controls match the filter. Press f or o to change it.</Text>}
      {rows.map((index, offset) => {
        const item = state.items[index];
        if (item === undefined) return null;
        const selected = state.top + offset === state.cursor;
        const line = [
          selected ? ">" : " ",
          fit(item.control.ismId, ID_WIDTH),
          fit(statusLabel(item), STATUS_WIDTH),
          fit(shownOutcome(item) ?? "-", outcomeWidth),
        ].join("");
        return (
          <Text key={item.control.ismId} inverse={color && selected} wrap="truncate-end">
            {line}
          </Text>
        );
      })}
    </Box>
  );
}
