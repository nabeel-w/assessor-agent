import { resolve } from "node:path";
import { parseArgs } from "#src/cli-args.ts";
import { buildArgs } from "#src/command.ts";
import { binaryName, type Target } from "#src/targets.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");

/** Exit codes follow the CLI contract: 1 for a usage error, 3 when a build fails. */
const EXIT_USAGE = 1;
const EXIT_BUILD_FAILED = 3;

async function buildTarget(target: Target): Promise<boolean> {
  process.stdout.write(`building ${target}\n`);
  const child = Bun.spawn([process.execPath, ...buildArgs(target)], {
    cwd: REPO_ROOT,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await child.exited;
  if (code !== 0) {
    process.stderr.write(`build failed for ${target} (exit ${code})\n`);
    return false;
  }
  process.stdout.write(`built dist/${target}/${binaryName(target)}\n`);
  return true;
}

/** Builds targets one at a time so logs stay readable; stops at the first failure. */
async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    return EXIT_USAGE;
  }
  for (const target of parsed.targets) {
    if (!(await buildTarget(target))) return EXIT_BUILD_FAILED;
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
