import { highlightedLines, type Segment } from "#src/review/highlight.ts";
import type { ReviewItem } from "#src/review/types.ts";

/** One line of the evidence pane: a file heading, or a line of cited text. */
export interface EvidenceLine {
  readonly heading: boolean;
  readonly segments: readonly Segment[];
}

/**
 * The evidence pane's lines for an item: each cited chunk's file as a heading, then its text with
 * the cited spans marked (FR-21: the assessor sees exactly what the proposal quotes).
 */
export const evidenceLines = (item: ReviewItem | undefined): EvidenceLine[] =>
  (item?.evidence ?? []).flatMap((chunk) => [
    { heading: true, segments: [{ text: chunk.file, cited: false }] },
    ...highlightedLines(chunk.text, chunk.spans).map((segments) => ({ heading: false, segments })),
  ]);
