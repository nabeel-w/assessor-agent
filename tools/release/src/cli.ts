#!/usr/bin/env bun
import { parseCommand } from "#src/cli-args.ts";
import { EXIT_INTERNAL, EXIT_USER, run } from "#src/commands.ts";
import { ReleaseError } from "#src/context.ts";

/** Entry point of the release tool; see USAGE in cli-args.ts. */
async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseCommand(argv);
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    return EXIT_USER;
  }
  return run(parsed.command);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    const user = err instanceof ReleaseError;
    process.stderr.write(
      `release: ${user ? "" : "internal error: "}${err instanceof Error ? err.message : "unknown"}\n`,
    );
    process.exitCode = user ? EXIT_USER : EXIT_INTERNAL;
  },
);
