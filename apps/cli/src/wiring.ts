import { bundledAssets } from "@aa/assets";
import { CliCommand, isCompiledEntryPath, systemClock, systemTimer } from "@aa/core";
import { bunKeyStore, sha256Digest } from "@aa/crypto";
import { modelClient } from "#src/model/client.ts";
import type { ProgramDeps } from "#src/program.ts";
import { clackPrompter } from "#src/prompt/clack.ts";

/** The hidden subcommand the parse sandbox starts (BUILD-SPEC, Parser isolation). */
export const PARSE_WORKER_COMMAND = CliCommand.enum.__parse;

export interface SelfCommandInput {
  /** The running executable: the `aa` binary, or `bun` when run from source. */
  readonly execPath: string;
  /**
   * The entry the runtime started (`Bun.main`): the embedded entry in the compiled binary, or
   * main.ts from source. Read at run time, because a bundled `import.meta.path` keeps the path
   * the module had at build time.
   */
  readonly entryPath: string;
}

/**
 * argv that starts the parse worker from this same executable, so there is one executable per
 * platform (principle P6): `aa __parse` in the compiled binary, `bun <main.ts> __parse` from source.
 */
export function parseWorkerCommand(input: SelfCommandInput): [string, ...string[]] {
  return isCompiledEntryPath(input.entryPath)
    ? [input.execPath, PARSE_WORKER_COMMAND]
    : [input.execPath, input.entryPath, PARSE_WORKER_COMMAND];
}

/** The worker command for this process. */
export const selfParseWorkerCommand = (): [string, ...string[]] =>
  parseWorkerCommand({ execPath: process.execPath, entryPath: Bun.main });

/**
 * The real adapters (BUILD-SPEC, Ports and adapters: product code imports an adapter only here):
 * the bundled assets, the OS keychain, SHA-256 from `@aa/crypto`, clack prompts when stdin and stderr are terminals, the
 * process environment, the system clock, this executable as the parse worker, the engagement's configured chat model and the Ink review screen on this terminal. Made lazily, per program, so tests that swap every
 * one of them never touch the keychain or the terminal.
 */
export const productionDeps = (): ProgramDeps => ({
  assets: bundledAssets,
  keyStore: bunKeyStore(),
  prompter: clackPrompter(process.stdin.isTTY === true && process.stderr.isTTY === true),
  env: process.env,
  clock: systemClock,
  timer: systemTimer,
  digest: sha256Digest,
  parseCommand: selfParseWorkerCommand(),
  chatModel: (engagement, deps) => modelClient(engagement, "chat", deps),
  reviewTerminal: {
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    // Loaded only when the screen opens: Ink must not load in the parse child or any other command.
    show: async (props) => (await import("@aa/ui")).showReviewScreen(props),
  },
  appTerminal: {
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    show: async (props) => (await import("@aa/ui")).showShell(props),
  },
});
