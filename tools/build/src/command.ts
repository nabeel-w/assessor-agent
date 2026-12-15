import type { Target } from "#src/targets.ts";

/** CLI entry point compiled into the binary, relative to the repo root. */
export const ENTRY = "apps/cli/src/main.ts";

/**
 * The exact `bun build` arguments from the BUILD-SPEC build rules, as an argument array so no
 * shell ever parses them. The two `--no-compile-autoload-*` flags are mandatory: a stray `.env` or
 * `bunfig.toml` in an evidence folder must not change the binary's behaviour.
 */
export function buildArgs(target: Target): string[] {
  return [
    "build",
    ENTRY,
    "--compile",
    `--target=${target}`,
    "--minify",
    "--sourcemap=linked",
    "--bytecode",
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    "--outfile",
    `dist/${target}/aa`,
  ];
}
