import { describe, expect, test } from "bun:test";
import { ParseOutput } from "@aa/core";
import fc from "fast-check";
import { createParsers } from "#src/registry.ts";
import { FIXTURES } from "./support/fixtures.ts";

const SEEDS = ["sample.eml", "sample.msg", "sample.zip"].map((name) =>
  (FIXTURES[name] as () => Uint8Array)(),
);
const PARSERS = createParsers();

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
  for (const parser of PARSERS) {
    const result = await parser.parse(bytes);
    expect(typeof result.ok).toBe("boolean");
    if (result.ok) expect(ParseOutput.safeParse(result.value).success).toBe(true);
    else expect(["SECURITY_LIMIT_EXCEEDED", "INTERNAL_PARSE_FAILED"]).toContain(result.error.code);
  }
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
