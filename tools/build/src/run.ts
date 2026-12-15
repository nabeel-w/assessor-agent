import { resolve } from "node:path";
import { buildArgs, DIST } from "#src/command.ts";
import { binaryName, type Target } from "#src/targets.ts";

/** The repository root: every build runs here, so the outfile paths in `buildArgs` resolve. */
export const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");

export interface RunBuildOptions {
  /** Output folder relative to the repo root; defaults to `dist`. */
  readonly outDir?: string;
  /** Environment for the `bun build` child; defaults to this process's environment. */
  readonly env?: Readonly<Record<string, string>>;
}

/** Runs the spec's `bun build` command for one target. Returns false if the build fails. */
export async function runBuild(target: Target, options: RunBuildOptions = {}): Promise<boolean> {
  const outDir = options.outDir ?? DIST;
  process.stdout.write(`building ${target}\n`);
  const child = Bun.spawn([process.execPath, ...buildArgs(target, outDir)], {
    cwd: REPO_ROOT,
    stdout: "inherit",
    stderr: "inherit",
    ...(options.env === undefined ? {} : { env: { ...options.env } }),
  });
  const code = await child.exited;
  if (code !== 0) {
    process.stderr.write(`build failed for ${target} (exit ${code})\n`);
    return false;
  }
  process.stdout.write(`built ${outDir}/${target}/${binaryName(target)}\n`);
  return true;
}
