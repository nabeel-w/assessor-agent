import { dirname, resolve } from "node:path";
import { OUT_DIR_OPTION } from "#src/cli-args.ts";
import { buildConfig, DIST, outfile } from "#src/command.ts";
import { staysInRealDist } from "#src/paths.ts";
import type { BuildTarget } from "#src/targets.ts";

/** The repository root: every build reads its inputs from here and writes under it. */
export const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");

/** This tool's command-line script, which `runBuild` starts for each build. */
const BUILD_SCRIPT = resolve(import.meta.dir, "build.ts");

/**
 * The one build runner: `Bun.build` with `buildConfig`, in this process. Returns false if the
 * build fails, or if the target's output folder leads out of dist/ through a symbolic link. Its
 * environment is this process's; `runBuild` gives a build its own.
 */
export async function buildInProcess(target: BuildTarget, outDir: string = DIST): Promise<boolean> {
  const targetDir = dirname(outfile(target, outDir));
  if (!staysInRealDist(REPO_ROOT, targetDir)) {
    process.stderr.write(`build refused for ${target}: ${targetDir} leads out of ${DIST}/\n`);
    return false;
  }
  process.stdout.write(`building ${target}\n`);
  const result = await Bun.build(buildConfig(target, REPO_ROOT, outDir));
  for (const log of result.logs) process.stderr.write(`${log}\n`);
  if (!result.success) {
    process.stderr.write(`build failed for ${target}\n`);
    return false;
  }
  process.stdout.write(`built ${outfile(target, outDir)}\n`);
  return true;
}

export interface RunBuildOptions {
  /** Output folder relative to the repo root; defaults to `dist`. */
  readonly outDir?: string;
  /** Environment for the build; defaults to this process's environment. */
  readonly env?: Readonly<Record<string, string>>;
}

/**
 * The build argv of build.ts for one target into `outDir`, so the release tool's builds run
 * `buildInProcess` in a child process of their own.
 */
export const buildScriptArgs = (target: BuildTarget, outDir: string): string[] => [
  BUILD_SCRIPT,
  OUT_DIR_OPTION,
  outDir,
  ...(target === "host" ? ["--host"] : ["--target", target]),
];

/**
 * Builds one target in a child process that runs `buildInProcess` (build.ts), with its own
 * environment (the release tool's fixed `SOURCE_DATE_EPOCH`, time zone and locale), so nothing in
 * the build reads this process's state. Returns false if the build fails.
 */
export async function runBuild(
  target: BuildTarget,
  options: RunBuildOptions = {},
): Promise<boolean> {
  const child = Bun.spawn([process.execPath, ...buildScriptArgs(target, options.outDir ?? DIST)], {
    cwd: REPO_ROOT,
    stdout: "inherit",
    stderr: "inherit",
    ...(options.env === undefined ? {} : { env: { ...options.env } }),
  });
  const code = await child.exited;
  if (code !== 0) process.stderr.write(`build failed for ${target} (exit ${code})\n`);
  return code === 0;
}
