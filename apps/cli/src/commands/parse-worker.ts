import { BUILT_IN_PARSERS } from "@aa/parse";
import { createParserRegistry, isParseWorkerEnv, runParseWorker } from "@aa/sandbox";
import type { Command } from "@commander-js/extra-typings";
import { PARSE_WORKER_COMMAND } from "#src/wiring.ts";

/**
 * `aa __parse`: the parse sandbox child. Hidden from help, and refused unless the sandbox started
 * it, so it never runs by accident in a terminal. It reads stdin and writes stdout only.
 */
export function registerParseWorker(program: Command): void {
  program
    .command(PARSE_WORKER_COMMAND, { hidden: true })
    .description("internal: parse one file from stdin inside the parse sandbox")
    .action(async () => {
      if (!isParseWorkerEnv(process.env)) {
        process.stderr.write(`aa: ${PARSE_WORKER_COMMAND} is internal to the parse sandbox\n`);
        process.exitCode = 1;
        return;
      }
      // PDF.js prefetches page objects without awaiting them, so a damaged PDF can leave a
      // rejected promise behind after the parse has settled. In this one-shot child that must
      // not end the process before the reply is written; the parse's own result decides it.
      process.on("unhandledRejection", () => undefined);
      await runParseWorker(createParserRegistry(BUILT_IN_PARSERS), {
        stdin: Bun.stdin.stream(),
        writeStdout: (bytes) => Bun.write(Bun.stdout, bytes),
      });
    });
}
