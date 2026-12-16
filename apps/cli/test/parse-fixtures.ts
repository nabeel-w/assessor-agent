import { resolve } from "node:path";
import type { ParseOutput, Result } from "@aa/core";
import { readFixture } from "@aa/parse/testing";
import { parseInSandbox } from "@aa/sandbox";

/** Synthetic files for parsing through the sandbox; built and checked by @aa/parse's tests. */
const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");
/** `aa __parse` run from source, as the parent starts it outside the compiled binary. */
export const SOURCE: [string, ...string[]] = [process.execPath, MAIN, "__parse"];

export { readFixture };

export const parseFixture = async (
  name: string,
  mediaType: string,
  command: [string, ...string[]] = SOURCE,
): Promise<Result<ParseOutput>> =>
  parseInSandbox({ mediaType, bytes: await readFixture(name) }, { command });

/** What the parent sees of an archive: each entry's path, status, type, claim and withheld name. */
export const entrySummary = (output: ParseOutput) =>
  output.entries?.map((e) => [
    e.path.join(" > "),
    e.status,
    e.mediaType,
    e.declaredMediaType,
    e.nameWithheld,
  ]);

export const SAMPLE_ZIP_ENTRIES: NonNullable<ReturnType<typeof entrySummary>> = [
  ["policy.txt", "parsed", "text/plain", undefined, undefined],
  ["mail/evidence.msg", "parsed", "application/vnd.ms-outlook", undefined, undefined],
  ["mail/evidence.msg > note.txt", "parsed", "text/plain", undefined, undefined],
  ["mail/forward.eml", "parsed", "message/rfc822", undefined, undefined],
  ["report.pdf", "parsed", "text/plain", "application/pdf", undefined],
  ["entry-5", "parsed", "text/plain", undefined, true],
];
