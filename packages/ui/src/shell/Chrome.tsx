import { Box, Text, useAnimation } from "ink";
import { KEYMAP } from "#src/shell/copy.ts";
import { styleOf } from "#src/shell/theme.tsx";
import type { Busy, BusyStep, ShellHeader } from "#src/shell/types.ts";

/**
 * The app's frame (P12): the header bar, the work-in-hand panel with its spinner and timers, the
 * footer's key line with the idle-lock countdown, and the help screen.
 */

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** Seconds as "4s", "1m 05s" or "1h 02m". */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** The header: the title, then each fact as `label value`, cut at the right edge. */
export function HeaderBar({ header, color }: { header: ShellHeader; color: boolean }) {
  return (
    <Box>
      <Text wrap="truncate-end">
        <Text {...styleOf(color, "accent", { bold: true })}>{"◆ aa "}</Text>
        <Text bold={color}>{header.title}</Text>
        {header.segments.map((segment) => (
          <Text key={segment.label}>
            <Text {...styleOf(color, "muted")}>{`  ${segment.label} `}</Text>
            <Text {...styleOf(color, segment.tone ?? "plain")}>{segment.value}</Text>
          </Text>
        ))}
      </Text>
    </Box>
  );
}

function stepMark(step: BusyStep, frame: number, color: boolean) {
  switch (step.state) {
    case "done":
      return <Text {...styleOf(color, "success")}>✓</Text>;
    case "failed":
      return <Text {...styleOf(color, "error")}>✗</Text>;
    case "active":
      return <Text {...styleOf(color, "accent")}>{SPINNER[frame % SPINNER.length]}</Text>;
    case "pending":
      return <Text {...styleOf(color, "muted")}>·</Text>;
  }
}

/** The most stages listed under the work in hand; older ones fold into one line. */
export const MAX_STEPS_SHOWN = 5;

/** The work in hand: its title, elapsed time and its latest stages, each with its own timer. */
export function BusyView({ busy, now, color }: { busy: Busy; now: () => number; color: boolean }) {
  const { frame } = useAnimation({ interval: 80 });
  const progress =
    busy.progress === undefined ? "" : `  ${busy.progress.done}/${busy.progress.total}`;
  const stop = busy.cancellable ? "  Esc to stop" : "";
  const earlier = Math.max(0, busy.steps.length - MAX_STEPS_SHOWN);
  return (
    <Box flexDirection="column" paddingX={1}>
      <Text wrap="truncate-end">
        <Text {...styleOf(color, "accent")}>{`${SPINNER[frame % SPINNER.length]} `}</Text>
        <Text bold={color}>{busy.title}</Text>
        <Text {...styleOf(color, "muted")}>
          {`  ${duration(now() - busy.startedAt)}${progress}${stop}`}
        </Text>
      </Text>
      {earlier > 0 && (
        <Text
          {...styleOf(color, "muted")}
        >{`  … ${earlier} earlier stage${earlier === 1 ? "" : "s"}`}</Text>
      )}
      {busy.steps.slice(earlier).map((step, i) => {
        const end = step.endedAt ?? now();
        const time = step.startedAt === undefined ? "" : `  ${duration(end - step.startedAt)}`;
        return (
          <Text key={earlier + i} wrap="truncate-end">
            {"  "}
            {stepMark(step, frame, color)}
            <Text {...styleOf(color, step.state === "pending" ? "muted" : "plain")}>
              {` ${step.label}`}
            </Text>
            <Text {...styleOf(color, "muted")}>{time}</Text>
          </Text>
        );
      })}
    </Box>
  );
}

/** The footer: what the keys do now, and when the engagement locks if nothing is pressed. */
export function FooterBar(props: {
  readonly keys: string;
  readonly lockAt: number | null;
  readonly now: () => number;
  readonly color: boolean;
  readonly note?: string | undefined;
}) {
  const { color } = props;
  const lock = props.lockAt === null ? "" : `locks in ${duration(props.lockAt - props.now())}`;
  return (
    <Box justifyContent="space-between">
      <Text {...styleOf(color, props.note === undefined ? "muted" : "warning")} wrap="truncate-end">
        {props.note ?? props.keys}
      </Text>
      {lock !== "" && <Text {...styleOf(color, "muted")}>{` ${lock}`}</Text>}
    </Box>
  );
}

/** The help screen: the keyboard map, in two columns. */
export function HelpView({ color, height }: { color: boolean; height: number }) {
  const lines = KEYMAP.flatMap((section) => [
    { kind: "title" as const, text: section.title },
    ...section.keys.map((k) => ({ kind: "key" as const, text: k.keys, does: k.does })),
    { kind: "blank" as const, text: "" },
  ]);
  return (
    <Box flexDirection="column" paddingX={1} height={height} overflow="hidden">
      {lines.map((line, i) =>
        line.kind === "key" ? (
          <Box key={i}>
            <Box width={36}>
              <Text {...styleOf(color, "accent")}>{`  ${line.text}`}</Text>
            </Box>
            <Text wrap="truncate-end">{line.does}</Text>
          </Box>
        ) : (
          <Text key={i} {...styleOf(color, "plain", { bold: true })}>
            {line.text}
          </Text>
        ),
      )}
      <Text {...styleOf(color, "muted")}>Any key returns.</Text>
    </Box>
  );
}
