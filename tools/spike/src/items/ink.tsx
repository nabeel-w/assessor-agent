import { Writable } from "node:stream";
import { Box, render, renderToString, Text } from "ink";
import { compiledWorkaround } from "#src/build-info.ts";
import { fromChecks, type SpikeItem } from "#src/result.ts";

const COLUMNS = 60;
const LABEL = "Assessor Agent spike";

function Panel() {
  return (
    <Box borderStyle="round" flexDirection="column" paddingX={1}>
      <Text bold>{LABEL}</Text>
      <Text>ISM-0001 {"→"} Effective (proposal)</Text>
    </Box>
  );
}

/** A non-TTY stdout that keeps what Ink writes, as a CI pipe would. */
function memoryStdout(): { stream: NodeJS.WriteStream; text: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(String(chunk));
      done();
    },
  });
  Object.assign(stream, { columns: COLUMNS, rows: 20, isTTY: false });
  return { stream: stream as unknown as NodeJS.WriteStream, text: () => chunks.join("") };
}

async function renderLive(): Promise<string> {
  const out = memoryStdout();
  const instance = render(<Panel />, {
    stdout: out.stream,
    debug: true,
    patchConsole: false,
    exitOnCtrlC: false,
  });
  instance.unmount();
  await instance.waitUntilExit();
  return out.text();
}

/** What the terminal looks like to the process; a human still has to try the real terminals. */
function terminalInfo(): string {
  const env = ["TERM", "WT_SESSION", "ConEmuANSI", "TERM_PROGRAM"]
    .filter((name) => process.env[name] !== undefined)
    .map((name) => `${name} set`);
  return `stdout isTTY=${Boolean(process.stdout.isTTY)}${env.length ? `, ${env.join(", ")}` : ""}`;
}

export const inkItem: SpikeItem = {
  name: "ink-render",
  async run() {
    const frame = renderToString(<Panel />, { columns: COLUMNS });
    const live = await renderLive();
    const outcome = fromChecks(
      {
        "renderToString has text": frame.includes(LABEL),
        "renderToString has round border": frame.includes("╭") && frame.includes("╯"),
        "render() to a non-TTY stream": live.includes(LABEL),
      },
      `Ink rendered a bordered panel (${frame.split("\n").length} lines, ${COLUMNS} columns); ${terminalInfo()}`,
    );
    return compiledWorkaround(
      outcome,
      'format "esm" (top-level await) and a react-devtools-core stub',
    );
  },
};
