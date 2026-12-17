import { render } from "ink";
import { ReviewScreen, type ReviewScreenProps } from "#src/review/ReviewScreen.tsx";

/** Where the screen reads keys and draws; the process's own terminal when left out. */
export interface ScreenStreams {
  readonly stdin?: NodeJS.ReadStream;
  readonly stdout?: NodeJS.WriteStream;
}

/**
 * Shows the review screen on the terminal's alternate screen, as `less` and `vim` do, so the
 * assessor's scrollback is left as it was; resolves when the assessor quits (q or Ctrl-C).
 */
export async function showReviewScreen(
  props: ReviewScreenProps,
  streams: ScreenStreams = {},
): Promise<void> {
  const app = render(<ReviewScreen {...props} />, { ...streams, alternateScreen: true });
  await app.waitUntilExit();
}
