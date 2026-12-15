import { isTarget, TARGETS, type Target } from "#src/targets.ts";

export type ParsedArgs = { ok: true; targets: Target[] } | { ok: false; message: string };

export const USAGE = `usage: bun tools/build/src/build.ts --all | --target <target>...
targets: ${TARGETS.join(", ")}`;

/** Parses `--all` or one or more `--target <t>` options into a de-duplicated target list. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  if (argv.length === 1 && argv[0] === "--all") return { ok: true, targets: [...TARGETS] };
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
