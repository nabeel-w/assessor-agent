import { render } from "ink";
import type { ScreenStreams } from "#src/review/show.tsx";
import { Shell, type ShellProps } from "#src/shell/Shell.tsx";

/**
 * Shows the app on the terminal's alternate screen, so the assessor's scrollback is left as it
 * was and no evidence stays in it after the app closes; resolves when the app closes (the store's
 * `closed`). Ctrl-C does not end the process: the app asks for it twice, then locks first.
 */
export async function showShell(props: ShellProps, streams: ScreenStreams = {}): Promise<void> {
  const app = render(<Shell {...props} />, {
    ...streams,
    alternateScreen: true,
    exitOnCtrlC: false,
  });
  await app.waitUntilExit();
}
