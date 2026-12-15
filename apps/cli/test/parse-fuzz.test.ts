import { beforeAll, describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { ParseOutput } from "@aa/core";
import {
  FIXTURES,
  fuzzInputs,
  goldenPath,
  PDF_UNAWAITED_PREFETCH,
  readFixture,
} from "@aa/parse/testing";
import { parseInSandbox, SANDBOX_ERRORS } from "@aa/sandbox";
import fc from "fast-check";
import { BINARY, buildBinary } from "./compiled-binary.ts";

const MAIN = resolve(import.meta.dir, "..", "src", "main.ts");
const COMMANDS = {
  source: [process.execPath, MAIN, "__parse"],
  compiled: [BINARY, "__parse"],
} as const satisfies Record<string, [string, ...string[]]>;

/** What a parser may answer with through the sandbox: text, or one of its own closed failures. */
const PARSER_FAILURES = [SANDBOX_ERRORS.parse_failed, SANDBOX_ERRORS.limit_exceeded];

beforeAll(buildBinary, 120_000);

describe("every parser runs in the sandbox child", () => {
  for (const [kind, command] of Object.entries(COMMANDS)) {
    test(`${kind}: each golden fixture parses to its golden output`, async () => {
      for (const { file, parser } of FIXTURES) {
        const bytes = await readFixture(file);
        const result = await parseInSandbox({ mediaType: parser.mediaType, bytes }, { command });
        expect(result).toEqual({ ok: true, value: await Bun.file(goldenPath(file)).json() });
      }
    }, 30_000);
  }

  test("a PDF.js rejection it never awaits does not end the worker", async () => {
    const bytes = await readFixture(PDF_UNAWAITED_PREFETCH);
    const result = await parseInSandbox(
      { mediaType: "application/pdf", bytes },
      { command: COMMANDS.compiled },
    );
    expect(result.ok).toBe(true);
  });
});

describe("fuzzing through the compiled binary (fast-check)", () => {
  for (const { file, parser } of FIXTURES) {
    test(`${parser.mediaType}: garbage and mutated ${file} always come back as a Result`, async () => {
      const original = await readFixture(file);
      await fc.assert(
        fc.asyncProperty(fuzzInputs(original), async (bytes) => {
          const job = { mediaType: parser.mediaType, bytes };
          const result = await parseInSandbox(job, { command: COMMANDS.compiled });
          if (result.ok) expect(ParseOutput.safeParse(result.value).success).toBe(true);
          else expect(PARSER_FAILURES).toContain(result.error);
        }),
        { numRuns: 25 },
      );
    }, 60_000);
  }
});
