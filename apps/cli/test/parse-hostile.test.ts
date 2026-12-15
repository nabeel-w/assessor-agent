import { describe, expect, test } from "bun:test";
import { parseInSandbox } from "@aa/sandbox";
import fc from "fast-check";
import {
  entrySummary,
  parseFixture,
  readFixture,
  SAMPLE_ZIP_ENTRIES,
  SOURCE,
} from "./parse-fixtures.ts";

describe("hostile files through the sandbox (P2-T4)", () => {
  test("an archive named as text is sniffed, opened and its unsafe name withheld", async () => {
    const result = await parseFixture("sample.zip", "text/plain");
    if (!result.ok) throw new Error(result.error.code);
    expect(result.value.mediaType).toBe("application/zip");
    expect(result.value.declaredMediaType).toBe("text/plain");
    expect(entrySummary(result.value)).toEqual(SAMPLE_ZIP_ENTRIES);
  }, 30_000);

  test("messages are parsed whatever the parent claimed they were", async () => {
    for (const [name, type] of [
      ["sample.msg", "application/vnd.ms-outlook"],
      ["sample.eml", "message/rfc822"],
    ]) {
      const result = await parseFixture(name as string, "application/octet-stream");
      expect(result.ok && result.value.mediaType).toBe(type as string);
    }
  }, 30_000);

  test("a zip bomb and an archive nested too deep come back as limit errors", async () => {
    for (const name of ["bomb.zip", "too-deep.zip"]) {
      const result = await parseFixture(name, "application/zip");
      expect(result.ok ? "ok" : result.error.code).toBe("SECURITY_LIMIT_EXCEEDED");
    }
  }, 30_000);

  test("mutated archives and messages always come back to the parent as a Result", async () => {
    const seeds = await Promise.all(["sample.zip", "sample.msg", "sample.eml"].map(readFixture));
    const hostile = fc
      .tuple(fc.constantFrom(...seeds), fc.array(fc.tuple(fc.nat(), fc.nat(255)), { maxLength: 8 }))
      .map(([seed, edits]) => {
        const bytes = seed.slice();
        for (const [at, value] of edits) bytes[at % bytes.byteLength] = value;
        return bytes;
      });
    await fc.assert(
      fc.asyncProperty(hostile, async (bytes) => {
        const result = await parseInSandbox(
          { mediaType: "application/zip", bytes },
          { command: SOURCE },
        );
        expect(typeof result.ok).toBe("boolean");
      }),
      { numRuns: 15 },
    );
  }, 120_000);
});
