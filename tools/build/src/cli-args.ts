import { DIST } from "#src/command.ts";
import { isBuildOutDir } from "#src/paths.ts";
import { type BuildTarget, isTarget, TARGETS, type Target } from "#src/targets.ts";

export type ParsedArgs = { ok: true; targets: BuildTarget[] } | { ok: false; message: string };

/** The option of build.ts that names the output folder (relative to the repo root). */
export const OUT_DIR_OPTION = "--out-dir";

export const USAGE = `usage: bun tools/build/src/build.ts [${OUT_DIR_OPTION} <dir>] --all | --host | --target <target>...
<dir> is dist (the default) or a folder under dist/.
targets: ${TARGETS.join(", ")}`;

/**
 * Parses `--all`, `--host` (this machine, into dist/host) or one or more `--target <t>` options
 * into a de-duplicated target list.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  if (argv.length === 1 && argv[0] === "--all") return { ok: true, targets: [...TARGETS] };
  if (argv.length === 1 && argv[0] === "--host") return { ok: true, targets: ["host"] };
  const targets: Target[] = [];
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag !== "--target" || value === undefined) return { ok: false, message: USAGE };
    if (!isTarget(value)) return { ok: false, message: `unknown target: ${value}\n${USAGE}` };
    if (!targets.includes(value)) targets.push(value);
  }
  if (targets.length === 0) return { ok: false, message: USAGE };
  return { ok: true, targets };
}

export type ParsedBuildArgs =
  { ok: true; outDir: string; targets: BuildTarget[] } | { ok: false; message: string };

/**
 * build.ts's arguments: an optional leading `--out-dir <dir>` (relative to the repo root), which
 * must be dist/ or a folder under it, as the release tool requires for its own, then the targets.
 */
export function parseBuildArgs(argv: readonly string[]): ParsedBuildArgs {
  const hasOutDir = argv[0] === OUT_DIR_OPTION;
  const outDir = hasOutDir ? argv[1] : DIST;
  if (outDir === undefined) return { ok: false, message: USAGE };
  if (!isBuildOutDir(outDir))
    return { ok: false, message: `not dist/ or a folder under it: ${outDir}\n${USAGE}` };
  const parsed = parseArgs(hasOutDir ? argv.slice(2) : argv);
  return parsed.ok ? { ok: true, outDir, targets: parsed.targets } : parsed;
}
