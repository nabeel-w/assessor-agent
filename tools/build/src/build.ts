import { parseArgs } from "#src/cli-args.ts";
import { DIST } from "#src/command.ts";
import { buildInProcess, OUT_DIR_OPTION } from "#src/run.ts";

/** Exit codes follow the CLI contract: 1 for a usage error, 3 when a build fails. */
const EXIT_USAGE = 1;
const EXIT_BUILD_FAILED = 3;

/** A leading `--out-dir <dir>` (relative to the repo root), then the target options. */
function splitOutDir(argv: readonly string[]): { outDir: string; rest: readonly string[] } {
  if (argv[0] !== OUT_DIR_OPTION || argv[1] === undefined) return { outDir: DIST, rest: argv };
  return { outDir: argv[1], rest: argv.slice(2) };
}

/** Builds targets one at a time so logs stay readable; stops at the first failure. */
async function main(argv: readonly string[]): Promise<number> {
  const { outDir, rest } = splitOutDir(argv);
  const parsed = parseArgs(rest);
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    return EXIT_USAGE;
  }
  for (const target of parsed.targets) {
    if (!(await buildInProcess(target, outDir))) return EXIT_BUILD_FAILED;
  }
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(
      `build: internal error (${err instanceof Error ? err.message : "unknown"})\n`,
    );
    process.exitCode = EXIT_BUILD_FAILED;
  },
);
