/**
 * Recreates the committed fixtures in ../fixtures from their synthetic builders, and with
 * `--golden` also rewrites each golden fixture's expected output from the registered parsers
 * (with the OCR pack's leaves for the image fixtures).
 * Review a golden diff by hand before committing it: the golden files are the parsers'
 * specification.
 *
 *   bun packages/parse/test/support/make-fixtures.ts [--golden]
 */
import { join } from "node:path";
import type { ParseOutput, Result } from "@aa/core";
import {
  FIXTURES,
  FIXTURES_DIR,
  GOLDEN,
  type Golden,
  goldenPath,
  OCR_GOLDEN,
  readFixture,
} from "./fixtures.ts";
import { parseWithOcr, testOcrEngine } from "./ocr.ts";
import { parseBytes } from "./parse.ts";

async function writeGoldens(
  goldens: readonly Golden[],
  parse: (bytes: Uint8Array, mediaType: string) => Promise<Result<ParseOutput>>,
): Promise<void> {
  for (const { file, mediaType } of goldens) {
    const result = await parse(await readFixture(file), mediaType);
    if (!result.ok) throw new Error(`${file} did not parse: ${result.error.code}`);
    await Bun.write(goldenPath(file), `${JSON.stringify(result.value, null, 2)}\n`);
  }
}

async function main(writeGolden: boolean): Promise<void> {
  for (const [file, build] of Object.entries(FIXTURES)) {
    await Bun.write(join(FIXTURES_DIR, file), await build());
  }
  if (!writeGolden) return;
  await writeGoldens(GOLDEN, parseBytes);
  const ocr = await testOcrEngine();
  try {
    await writeGoldens(OCR_GOLDEN, (bytes, mediaType) => parseWithOcr(ocr, bytes, mediaType));
  } finally {
    await ocr.close();
  }
}

await main(process.argv.includes("--golden"));
