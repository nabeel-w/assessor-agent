import { dirname, join } from "node:path";
import { CliCommand } from "@aa/core";
import { OCR_WORKER_SPECIFIER } from "@aa/parse";

/** The hidden subcommand the parse sandbox starts (BUILD-SPEC, Parser isolation). */
export const PARSE_WORKER_COMMAND = CliCommand.enum.__parse;

/**
 * True for an entry path inside a `bun build --compile` executable: the embedded entry lives
 * under `/$bunfs/` on Linux and macOS and under `B:\~BUN\` on Windows.
 */
export const isCompiledEntryPath = (entryPath: string): boolean =>
  /^(?:\/\$bunfs\/|[A-Za-z]:[\\/]~BUN[\\/])/.test(entryPath);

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
 * The OCR worker script's name next to the entry in the compiled binary: tools/build compiles
 * packages/parse/src/ocr/ocr-worker.ts as an extra entrypoint named `[name].[ext]`.
 */
export const OCR_WORKER_BUNDLED = "ocr-worker.js";

/**
 * The OCR worker script for this process: embedded in the binary, or the source file, resolved
 * from the entry at run time.
 */
export const ocrWorkerPath = (entryPath: string = Bun.main): string =>
  isCompiledEntryPath(entryPath)
    ? join(dirname(entryPath), OCR_WORKER_BUNDLED)
    : Bun.resolveSync(OCR_WORKER_SPECIFIER, dirname(entryPath));
