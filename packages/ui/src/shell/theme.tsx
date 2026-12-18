import { Text } from "ink";
import type { Line, Segment } from "#src/shell/layout.ts";
import type { Tone } from "#src/shell/types.ts";

/**
 * The app's colours (P12). With `color` false (NO_COLOR, or no colour terminal) nothing is
 * coloured, bold, dimmed or inverted, so the app reads the same in plain text.
 */
const COLOURS: Readonly<Record<Tone, string | undefined>> = {
  plain: undefined,
  accent: "cyan",
  info: "blue",
  success: "green",
  warning: "yellow",
  error: "red",
  muted: "gray",
};

export interface Styled {
  readonly color?: string;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly dimColor?: boolean;
  readonly inverse?: boolean;
}

/** Ink text props for a tone, or none at all without colour. */
export function styleOf(
  color: boolean,
  tone: Tone | undefined,
  extra: { bold?: boolean | undefined; italic?: boolean | undefined } = {},
): Styled {
  if (!color) return {};
  const colour = tone === undefined ? undefined : COLOURS[tone];
  return {
    ...(colour !== undefined && { color: colour }),
    ...(extra.bold === true && { bold: true }),
    ...(extra.italic === true && { italic: true }),
  };
}

/** The inverse bar of a selected row, or a "> " marker without colour (drawn by the caller). */
export const selectedStyle = (color: boolean, on: boolean): Styled =>
  color && on ? { inverse: true } : {};

/** One run of text in its style. */
export function SegmentText({ segment, color }: { segment: Segment; color: boolean }) {
  return <Text {...styleOf(color, segment.tone, segment)}>{segment.text}</Text>;
}

/** One screen line: its runs, cut at the edge rather than wrapped (layout already wrapped it). */
export function LineText({ line, color }: { line: Line; color: boolean }) {
  return (
    <Text wrap="truncate-end">
      {line.map((segment, i) => (
        <SegmentText key={i} segment={segment} color={color} />
      ))}
    </Text>
  );
}

/** The border colour of a panel, or none without colour. */
export const borderOf = (color: boolean, tone: Tone = "muted"): { borderColor?: string } => {
  const colour = COLOURS[tone];
  return color && colour !== undefined ? { borderColor: colour } : {};
};
