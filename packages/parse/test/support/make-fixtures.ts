/**
 * Recreates the parser fixtures in ../fixtures from the synthetic sources, and with `--golden`
 * also rewrites each fixture's expected output from the parsers. Review a golden diff by hand
 * before committing it: the golden files are the parsers' specification.
 *
 *   bun packages/parse/test/support/make-fixtures.ts [--golden]
 */
import { join } from "node:path";
import { writeXlsx } from "hucre";
import {
  CSV_SOURCE,
  DOCX_ENTRIES,
  MARKDOWN_SOURCE,
  PDF_PAGES,
  TEXT_SOURCE,
  XLSX_WORKBOOK,
} from "./fixture-sources.ts";
import { FIXTURES, FIXTURES_DIR, goldenPath } from "./fixtures.ts";
import { simplePdf } from "./pdf-writer.ts";
import { storedZip } from "./zip.ts";

const encode = (text: string) => new TextEncoder().encode(text);

const SOURCES: Readonly<Record<string, () => Promise<Uint8Array> | Uint8Array>> = {
  "sample.txt": () => encode(TEXT_SOURCE),
  "sample.md": () => encode(MARKDOWN_SOURCE),
  "sample.csv": () => encode(CSV_SOURCE),
  "sample.pdf": () => simplePdf(PDF_PAGES),
  "sample.docx": () => storedZip(DOCX_ENTRIES),
  "sample.xlsx": () => writeXlsx(XLSX_WORKBOOK),
};

async function main(writeGolden: boolean): Promise<void> {
  for (const fixture of FIXTURES) {
    const make = SOURCES[fixture.file];
    if (make === undefined) throw new Error(`no source for ${fixture.file}`);
    const bytes = await make();
    await Bun.write(join(FIXTURES_DIR, fixture.file), bytes);
    if (!writeGolden) continue;
    const result = await fixture.parser.parse(bytes);
    if (!result.ok) throw new Error(`${fixture.file} did not parse: ${result.error.code}`);
    await Bun.write(goldenPath(fixture.file), `${JSON.stringify(result.value, null, 2)}\n`);
  }
}

await main(process.argv.includes("--golden"));
