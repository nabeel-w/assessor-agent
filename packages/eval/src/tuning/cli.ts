import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { PROPOSE_PROMPTS, type VersionedPrompt } from "@aa/agent";
import { aaError, err, ok, type Result } from "@aa/core";
import { tuningMarkdown } from "#src/markdown/tuning.ts";
import {
  type CliIo,
  failer,
  json,
  matrixOptions,
  PROCESS_IO,
  readArgs,
  readMatrix,
} from "#src/matrix/cli.ts";
import { runTuning } from "#src/tuning/run.ts";

/**
 * `bun run eval:tune`: the tuning loop (P5-T6). Runs the matrix once per proposal prompt version
 * and writes, in `--out`, `results.json` (a `TuningResult`) and `results.md`, then prints the
 * Markdown. The committed results are in `packages/eval/tuning/`. Same options as
 * `eval:matrix`, plus `--prompts`.
 */

export const USAGE =
  "usage: bun run eval:tune --matrix <matrix.json> --out <dir> [--prompts all|propose@1,propose@2] [--controls subset|all|ISM-0041,ISM-0043] [--dry-run] [--pack <dir>]\n";

const BAD_ARGS = aaError("USER_INVALID_ARGUMENT", USAGE.trim());

/** `--prompts` taken out of `argv` (default `all`); the rest are the matrix's options. */
function splitPrompts(argv: readonly string[]): Result<{ prompts: string; rest: string[] }> {
  const rest: string[] = [];
  let prompts: string | undefined;
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at] as string;
    if (arg.startsWith("--prompts=")) prompts = arg.slice("--prompts=".length);
    else if (arg === "--prompts") {
      prompts = argv[at + 1];
      at += 1;
      if (prompts === undefined) return err(BAD_ARGS);
    } else rest.push(arg);
  }
  return ok({ prompts: prompts ?? "all", rest });
}

/** The prompt versions named, each a version the agent ships, each once. */
export function choosePrompts(text: string): Result<VersionedPrompt[]> {
  if (text === "all") return ok([...PROPOSE_PROMPTS]);
  const names = text.split(",").map((name) => name.trim());
  const byVersion = new Map(PROPOSE_PROMPTS.map((prompt) => [prompt.version as string, prompt]));
  const chosen = names.flatMap((name) => byVersion.get(name) ?? []);
  const distinct = new Set(names).size === names.length;
  return distinct && chosen.length === names.length ? ok(chosen) : err(BAD_ARGS);
}

/** Runs the command; returns the exit code. */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  const fail = failer(io);
  const split = splitPrompts(argv);
  if (!split.ok) return fail(split.error);
  const prompts = choosePrompts(split.value.prompts);
  if (!prompts.ok) return fail(prompts.error);
  const args = readArgs(split.value.rest, BAD_ARGS);
  if (!args.ok) return fail(args.error);
  const matrix = await readMatrix(args.value.matrix);
  if (!matrix.ok) return fail(matrix.error);
  const result = await runTuning({
    ...matrixOptions(args.value, matrix.value, io.env),
    prompts: prompts.value,
  });
  if (!result.ok) return fail(result.error);
  const markdown = tuningMarkdown(result.value);
  await mkdir(args.value.out, { recursive: true });
  await Bun.write(join(args.value.out, "results.json"), json(result.value));
  await Bun.write(join(args.value.out, "results.md"), markdown);
  io.stdout(markdown);
  return 0;
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2), PROCESS_IO));
}
