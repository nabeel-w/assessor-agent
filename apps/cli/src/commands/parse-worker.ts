import { PARSE_LIMITS } from "@aa/core";
import { createParsers, type LeafParser } from "@aa/parse";
import {
  createParserRegistry,
  failOnStrayRejection,
  isParseWorkerEnv,
  runParseWorker,
  watchStrayRejections,
} from "@aa/sandbox";
import type { Command } from "@commander-js/extra-typings";
import { PARSE_WORKER_COMMAND } from "#src/wiring.ts";

/**
 * The parse child's body, wired once for `aa __parse` (and for the tests' stand-in leaves; no
 * `leaves` means the built-in ones). The sandbox's stray-rejection guard goes both to the leaves
 * that read under it (PDF), so such a rejection fails that file alone, and to the worker, which
 * fails the whole job for one seen outside every leaf's scope.
 */
export function runWiredParseWorker(leaves?: readonly LeafParser[]): Promise<void> {
  const strayRejectionSeen = watchStrayRejections();
  const parsers = createParsers(leaves, PARSE_LIMITS, failOnStrayRejection);
  return runParseWorker(createParserRegistry(parsers), {
    stdin: Bun.stdin.stream(),
    writeStdout: (bytes) => Bun.write(Bun.stdout, bytes),
    strayRejectionSeen,
  });
}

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
      await runWiredParseWorker();
    });
}
