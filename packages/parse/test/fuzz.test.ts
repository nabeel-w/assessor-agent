import { describe, expect, test } from "bun:test";
import { ParseOutput, type ParserPort } from "@aa/core";
import fc from "fast-check";
import { FIXTURES, readFixture } from "./support/fixtures.ts";
import { fuzzInputs } from "./support/mutate.ts";

const PARSE_ERRORS = ["INTERNAL_PARSE_FAILED", "SECURITY_LIMIT_EXCEEDED"];

/** The parser contract: never throws; returns schema-valid output or a parse error. */
async function expectContract(parser: ParserPort, bytes: Uint8Array): Promise<void> {
  const result = await parser.parse(bytes);
  if (result.ok) expect(ParseOutput.safeParse(result.value).success).toBe(true);
  else expect(PARSE_ERRORS).toContain(result.error.code);
}

/**
 * PDF.js prefetches page objects without awaiting them, so a damaged PDF can leave a rejected
 * promise behind after the parse has settled, which `bun test` reports as a failure. The PDF
 * parser is fuzzed through the sandbox child instead (apps/cli/test/parse-fuzz.test.ts), where
 * the worker tolerates such strays.
 */
const IN_PROCESS = FIXTURES.filter(({ parser }) => parser.mediaType !== "application/pdf");

describe("parsers in process (fast-check)", () => {
  for (const { file, parser } of IN_PROCESS) {
    test(`${parser.mediaType}: garbage and mutated ${file} never throw`, async () => {
      const inputs = fuzzInputs(await readFixture(file));
      await fc.assert(
        fc.asyncProperty(inputs, (bytes) => expectContract(parser, bytes)),
        { numRuns: 200 },
      );
    }, 60_000);
  }

  test("text parsers keep every non-blank line of any string, in order", async () => {
    const text = fc.string({ unit: "grapheme", maxLength: 300 });
    await fc.assert(
      fc.asyncProperty(text, async (source) => {
        const result = await FIXTURES[0]?.parser.parse(new TextEncoder().encode(source));
        if (!result?.ok) throw new Error("text did not parse");
        const kept = result.value.segments.flatMap((s) => s.text.split("\n"));
        const expected = source.split(/\r\n|\r|\n/).filter((line) => line.trim() !== "");
        expect(kept.filter((line) => line.trim() !== "")).toEqual(expected);
      }),
    );
  });
});
