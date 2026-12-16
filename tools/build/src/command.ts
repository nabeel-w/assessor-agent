import type { Target } from "#src/targets.ts";

/** CLI entry point compiled into the binary, relative to the repo root. */
export const ENTRY = "apps/cli/src/main.ts";

/** Default output folder, relative to the repo root; each target builds into `<outDir>/<target>/`. */
export const DIST = "dist";

/**
 * The exact `bun build` arguments from the BUILD-SPEC build rules, as an argument array so no
 * shell ever parses them. The two `--no-compile-autoload-*` flags are mandatory: a stray `.env` or
 * `bunfig.toml` in an evidence folder must not change the binary's behaviour.
 */
export function buildArgs(target: Target, outDir: string = DIST): string[] {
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
    `${outDir}/${target}/aa`,
  ];
}
