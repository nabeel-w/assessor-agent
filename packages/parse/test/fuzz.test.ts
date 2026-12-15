import { describe, expect, test } from "bun:test";
import { ParseOutput, type ParserPort } from "@aa/core";
import fc from "fast-check";
import { MEDIA } from "#src/media-types.ts";
import { createParsers } from "#src/registry.ts";
import { FIXTURES, GOLDEN, readFixture } from "./support/fixtures.ts";
import { fuzzInputs } from "./support/mutate.ts";
import { leafFor } from "./support/parse.ts";

const PARSE_ERRORS = ["INTERNAL_PARSE_FAILED", "SECURITY_LIMIT_EXCEEDED"];
const PARSERS = createParsers();
const registered = (mediaType: string) =>
  PARSERS.find((parser) => parser.mediaType === mediaType) as ParserPort;

/** The parser contract: never throws; settles to schema-valid output or a parse error. */
async function expectContract(parser: ParserPort, bytes: Uint8Array): Promise<void> {
  const result = await parser.parse(bytes);
  expect(typeof result.ok).toBe("boolean");
  if (result.ok) expect(ParseOutput.safeParse(result.value).success).toBe(true);
  else expect(PARSE_ERRORS).toContain(result.error.code);
}

/**
 * PDF.js prefetches page objects without awaiting them, so a damaged PDF can leave a rejected
 * promise behind. The PDF leaf fails such a parse (`failOnStrayRejection`), but it sees the
 * rejection through `process.on("unhandledRejection")`, which `bun test` bypasses: it reports the
 * rejection as a failure of its own. The PDF parser is fuzzed through the sandbox child instead
 * (apps/cli/test/parse-fuzz.test.ts), as the worker runs it.
 */
const IN_PROCESS = GOLDEN.filter(({ mediaType }) => mediaType !== MEDIA.pdf);

describe("leaf parsers in process (fast-check)", () => {
  for (const { file, mediaType } of IN_PROCESS) {
    test(`${mediaType}: garbage and mutated ${file}, as the leaf and as registered`, async () => {
      const inputs = fuzzInputs(await readFixture(file));
      await fc.assert(
        fc.asyncProperty(inputs, async (bytes) => {
          await expectContract(leafFor(mediaType), bytes);
          await expectContract(registered(mediaType), bytes);
        }),
        { numRuns: 200 },
      );
    }, 60_000);
  }

  test("text parsers keep every non-blank line of any string, in order", async () => {
    const text = fc.string({ unit: "grapheme", maxLength: 300 });
    await fc.assert(
      fc.asyncProperty(text, async (source) => {
        const result = await leafFor(MEDIA.text).parse(new TextEncoder().encode(source));
        if (!result.ok) throw new Error("text did not parse");
        const kept = result.value.segments.flatMap((s) => s.text.split("\n"));
        const expected = source.split(/\r\n|\r|\n/).filter((line) => line.trim() !== "");
        expect(kept.filter((line) => line.trim() !== "")).toEqual(expected);
      }),
    );
  });
});

const SEEDS = await Promise.all(
  ["sample.eml", "sample.msg", "sample.zip"].map((name) =>
    (FIXTURES[name] as () => Uint8Array | Promise<Uint8Array>)(),
  ),
);

/** A seed file with a few bytes overwritten, cut short or both: the usual shape of a hostile file. */
const mutated = fc
  .tuple(
    fc.constantFrom(...SEEDS),
    fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 255 })), { maxLength: 12 }),
    fc.option(fc.nat()),
  )
  .map(([seed, edits, cut]) => {
    const bytes = seed.slice(0, cut === null ? undefined : (cut % seed.byteLength) + 1);
    for (const [at, value] of edits) bytes[at % bytes.byteLength] = value;
    return bytes;
  });

/** Parses with every registered parser; each must settle to a Result with schema-valid output. */
async function expectResults(bytes: Uint8Array) {
  for (const parser of PARSERS) await expectContract(parser, bytes);
}

describe("fuzzing the registered parsers", () => {
  test("mutated zips, emails and messages always give a Result", async () => {
    await fc.assert(fc.asyncProperty(mutated, expectResults), { numRuns: 1_000 });
  }, 60_000);

  test("random bytes always give a Result", async () => {
    await fc.assert(fc.asyncProperty(fc.uint8Array({ maxLength: 2_048 }), expectResults), {
      numRuns: 300,
    });
  }, 60_000);
});
