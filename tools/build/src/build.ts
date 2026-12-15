import { parseArgs } from "#src/cli-args.ts";
import { runBuild } from "#src/run.ts";

/** Exit codes follow the CLI contract: 1 for a usage error, 3 when a build fails. */
const EXIT_USAGE = 1;
const EXIT_BUILD_FAILED = 3;

/** Builds targets one at a time so logs stay readable; stops at the first failure. */
async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    return EXIT_USAGE;
  }
  for (const target of parsed.targets) {
    if (!(await runBuild(target))) return EXIT_BUILD_FAILED;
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
