/**
 * Recreates the committed fixtures in ../fixtures from their synthetic builders, and with
 * `--golden` also rewrites each golden fixture's expected output from the registered parsers.
 * Review a golden diff by hand before committing it: the golden files are the parsers'
 * specification.
 *
 *   bun packages/parse/test/support/make-fixtures.ts [--golden]
 */
import { join } from "node:path";
import { FIXTURES, FIXTURES_DIR, GOLDEN, goldenPath, readFixture } from "./fixtures.ts";
import { parseBytes } from "./parse.ts";

async function main(writeGolden: boolean): Promise<void> {
  for (const [file, build] of Object.entries(FIXTURES)) {
    await Bun.write(join(FIXTURES_DIR, file), await build());
  }
  if (!writeGolden) return;
  for (const { file, parser } of GOLDEN) {
    const result = await parseBytes(await readFixture(file), parser.mediaType);
    if (!result.ok) throw new Error(`${file} did not parse: ${result.error.code}`);
    await Bun.write(goldenPath(file), `${JSON.stringify(result.value, null, 2)}\n`);
  }
}

await main(process.argv.includes("--golden"));
