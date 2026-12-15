import { writeFileSync } from "node:fs";
import { parseArgs } from "#src/cli-args.ts";
import { ITEMS } from "#src/items/index.ts";
import { runItem, type SpikeResult } from "#src/result.ts";

/** Exit codes follow the CLI contract: 1 for a usage error, 3 for an internal error. A `fail` item is
 * a finding, not an error: it is reported in the results and the run still exits 0. */
const EXIT_USAGE = 1;
const EXIT_INTERNAL = 3;

async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(
    argv,
    ITEMS.map((item) => item.name),
  );
  if (!parsed.ok) {
    process.stderr.write(`${parsed.message}\n`);
    return EXIT_USAGE;
  }
  const { mode, out, only } = parsed.args;
  const selected = only.length ? ITEMS.filter((item) => only.includes(item.name)) : ITEMS;
  const results: SpikeResult[] = [];
  for (const item of selected) {
    const result = await runItem(item, mode);
    results.push(result);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    // Written after every item: a crash in a later item (a native abort) keeps earlier results.
    if (out) writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
  }
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(
      `spike: internal error (${err instanceof Error ? err.message : "unknown"})\n`,
    );
    process.exitCode = EXIT_INTERNAL;
  },
);
