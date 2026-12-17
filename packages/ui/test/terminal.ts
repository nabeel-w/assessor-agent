import { PassThrough, Writable } from "node:stream";
import type { ScreenStreams } from "#src/review/show.tsx";

/**
 * A fake terminal for the review screen's tests: a stdin that says it is a TTY and takes key
 * presses, and a stdout of a fixed size that keeps every frame Ink draws. No real terminal is
 * needed, so the tests run the same on every CI runner.
 */
export interface FakeTerminal extends Required<ScreenStreams> {
  /** Everything drawn so far. */
  output(): string;
  /** The last frame drawn (Ink's debug mode writes each frame whole). */
  lastFrame(): string;
  /** Types `keys` and waits for Ink to draw the result. */
  type(keys: string): Promise<void>;
  /** How many frames have been drawn. */
  frames(): number;
}

export const KEYS = {
  down: "\u001b[B",
  up: "\u001b[A",
  pageDown: "\u001b[6~",
  enter: "\r",
  escape: "\u001b",
} as const;

export function fakeTerminal(columns = 120, rows = 30): FakeTerminal {
  const frames: string[] = [];
  let waiting: (() => void) | undefined;
  const stdout = new Writable({
    write(chunk, _encoding, done) {
      frames.push(String(chunk));
      waiting?.();
      done();
    },
  });
  Object.assign(stdout, { columns, rows, isTTY: false });
  const stdin = new PassThrough();
  Object.assign(stdin, {
    isTTY: true,
    setRawMode: () => stdin,
    ref: () => stdin,
    unref: () => stdin,
  });
  const drawn = () =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1000);
      waiting = () => {
        clearTimeout(timer);
        waiting = undefined;
        // Let React finish the commit that triggered this write before reading the frame.
        setTimeout(resolve, 0);
      };
    });
  return {
    stdin: stdin as unknown as NodeJS.ReadStream,
    stdout: stdout as unknown as NodeJS.WriteStream,
    output: () => frames.join(""),
    lastFrame: () => frames.at(-1) ?? "",
    frames: () => frames.length,
    async type(keys) {
      const next = drawn();
      stdin.write(keys);
      await next;
    },
  };
}
