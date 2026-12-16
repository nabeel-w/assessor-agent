#!/usr/bin/env bun
// First, so the parse child has no network before anything else loads.
import "#src/parse-child-offline.ts";
import { buildProgram } from "./program.ts";

// No top-level await: `--bytecode` builds need a module without it.
buildProgram()
  .parseAsync(process.argv)
  .catch((err: unknown) => {
    process.stderr.write(`aa: internal error (${err instanceof Error ? err.name : "unknown"})\n`);
    process.exitCode = 3;
  });
