import { describe, expect, test } from "bun:test";
import { MB, type MediaType, PARSE_LIMITS, type ParsedEntry, type ParserPort } from "@aa/core";
import { docxParser } from "#src/docx.ts";
import { MEDIA, ZIP_FAMILY } from "#src/media-types.ts";
import { LEAF_PARSERS, parseFileBytes } from "#src/registry.ts";
import { ExpansionBudget } from "#src/tree/budget.ts";
import { xlsxParser } from "#src/xlsx.ts";
import { verifyZipContainer } from "#src/zip/verify.ts";
import { isCanonical } from "./support/canonical-leaf.ts";
import { GOLDEN, readFixture } from "./support/fixtures.ts";
import { errorCode, expectOk } from "./support/parse.ts";
import { sampleEml } from "./support/samples.ts";
import { buildZip, nestZip } from "./support/zip-builder.ts";

/**
 * End to end with the real DOCX (mammoth) and XLSX (hucre) leaves, as the worker registers them:
 * the zip checks run before either leaf at every depth, a file that fails them never reaches the
 * leaf, and a leaf is handed only the canonical copy of what was checked.
 */

const UNREADABLE = "INTERNAL_PARSE_FAILED";
const REAL_LEAVES = new Map<MediaType, ParserPort>([
  [MEDIA.docx, docxParser],
  [MEDIA.xlsx, xlsxParser],
]);

/** The registered leaves, with the real DOCX and XLSX ones wrapped to record what they are given. */
function parseRecording(bytes: Uint8Array, declared: MediaType = MEDIA.unknown) {
  const inputs: Uint8Array[] = [];
  const leaves = LEAF_PARSERS.map((leaf) =>
    REAL_LEAVES.has(leaf.mediaType)
      ? {
          mediaType: leaf.mediaType,
          parse: (input: Uint8Array) => {
            inputs.push(input);
            return leaf.parse(input);
          },
        }
      : leaf,
  );
  return { result: parseFileBytes(bytes, declared, leaves), inputs };
}

/** `bytes` stored as `name` inside a zip, inside `depth - 1` more zips: the file is at `depth`. */
const atDepth = (bytes: Uint8Array, name: string, depth: number) =>
  nestZip(buildZip([{ name, data: bytes, method: 0 }]), "level.zip", depth - 1);

const asAttachment = (bytes: Uint8Array, name: string, type: MediaType) =>
  sampleEml({ name, type, bytes });

/** The entry for `name`, wherever it sits in the tree. */
const entryNamed = (entries: readonly ParsedEntry[] | undefined, name: string) =>
  entries?.find((entry) => entry.path.at(-1) === name);

const chars = (segments: readonly { text: string }[]) =>
  segments.reduce((n, segment) => n + segment.text.length, 0);

/** #89's layouts A, C and D, which an unguarded leaf reads as a 1,000,000-character document. */
const HOSTILE: [string, MediaType, boolean][] = [
  ["hostile-a-gap.docx", MEDIA.docx, true],
  ["hostile-b-zip64x2.docx", MEDIA.docx, false],
  ["hostile-c-eocd.xlsx", MEDIA.xlsx, true],
  ["hostile-d-descriptor.xlsx", MEDIA.xlsx, true],
];

describe("hostile documents never reach the real leaves", () => {
  test.each(HOSTILE)("%s: an unguarded leaf is fooled by it", async (name, type, fools) => {
    const raw = await (REAL_LEAVES.get(type) as ParserPort).parse(await readFixture(name));
    if (fools) expect(raw.ok && chars(raw.value.segments)).toBeGreaterThan(900_000);
    else expect(errorCode(raw)).toBe(UNREADABLE);
  });

  test.each(HOSTILE)("%s fails the zip pre-check itself", async (name) => {
    const bytes = await readFixture(name);
    const verified = verifyZipContainer(bytes, new ExpansionBudget(PARSE_LIMITS, bytes.byteLength));
    expect(errorCode(verified)).toBe(UNREADABLE);
  });

  test.each(HOSTILE)("%s at the top, claimed any way, is refused", async (name, type) => {
    for (const declared of [type, MEDIA.zip, MEDIA.unknown]) {
      const { result, inputs } = parseRecording(await readFixture(name), declared);
      expect(errorCode(await result)).toBe(UNREADABLE);
      expect(inputs).toEqual([]);
    }
  });

  /*
   * Layouts A to C are not even read as documents: their central directory does not pass the
   * zip reader, so they sniff as plain zips, and a zip three deep breaks the nesting limit.
   */
  test.each(HOSTILE)("%s one, two and three zips deep fails, never parsed", async (name) => {
    for (const depth of [1, 2, 3]) {
      const { result, inputs } = parseRecording(atDepth(await readFixture(name), name, depth));
      const parsed = await result;
      const entry = parsed.ok ? entryNamed(parsed.value.entries, name) : undefined;
      const outcome = entry === undefined ? errorCode(parsed) : [entry.path.length, entry.status];
      const allowed = [[depth, "failed"], ...(depth === 3 ? ["SECURITY_LIMIT_EXCEEDED"] : [])];
      expect(allowed).toContainEqual(outcome);
      expect(inputs).toEqual([]);
    }
  });

  test.each(HOSTILE)(
    "%s attached to an .eml, and that .eml in a zip, fails",
    async (name, type) => {
      const eml = asAttachment(await readFixture(name), name, type);
      for (const bytes of [eml, atDepth(eml, "forward.eml", 1)]) {
        const { result, inputs } = parseRecording(bytes);
        expect(entryNamed(expectOk(await result).entries, name)?.status).toBe("failed");
        expect(inputs).toEqual([]);
      }
    },
  );
});

describe("a DOCX-shaped bomb never reaches mammoth", () => {
  /** A real DOCX whose document part inflates about 1000:1: sniffed as a DOCX, over the ratio. */
  const bomb = buildZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: "<Relationships/>" },
    { name: "word/document.xml", data: `<w:document>${"a".repeat(5 * MB)}</w:document>` },
  ]);

  test("at the top, three zips deep and attached to an .eml, the whole file is refused", async () => {
    for (const bytes of [
      bomb,
      atDepth(bomb, "bomb.docx", 3),
      asAttachment(bomb, "bomb.docx", MEDIA.docx),
    ]) {
      const { result, inputs } = parseRecording(bytes, MEDIA.docx);
      expect(errorCode(await result)).toBe("SECURITY_LIMIT_EXCEEDED");
      expect(inputs).toEqual([]);
    }
  });
});

/** Honest documents: the golden fixtures and #89's honest files (one streamed, with a comment). */
const HONEST: [string, MediaType][] = [
  ["sample.docx", MEDIA.docx],
  ["sample.xlsx", MEDIA.xlsx],
  ["honest.docx", MEDIA.docx],
  ["honest-streamed.xlsx", MEDIA.xlsx],
];

/** Expects one leaf call, on a canonical copy, giving the segments the leaf gives the raw file. */
async function expectReadAsRaw(name: string, type: MediaType, bytes: Uint8Array) {
  const raw = await (REAL_LEAVES.get(type) as ParserPort).parse(await readFixture(name));
  if (!raw.ok) throw new Error(raw.error.code);
  const { result, inputs } = parseRecording(bytes);
  const entry = entryNamed(expectOk(await result).entries, name);
  expect([entry?.status, entry?.mediaType]).toEqual(["parsed", type]);
  expect(entry?.segments).toEqual(raw.value.segments);
  expect(inputs).toHaveLength(1);
  expect(isCanonical(inputs[0] as Uint8Array)).toBe(true);
}

describe("honest documents reach the real leaves as their canonical copy", () => {
  test.each(HONEST)("%s inside a zip, at depths 1 and 3", async (name, type) => {
    for (const depth of [1, 3]) {
      await expectReadAsRaw(name, type, atDepth(await readFixture(name), name, depth));
    }
  });

  test.each(HONEST)("%s attached to an .eml, and that .eml in a zip", async (name, type) => {
    const eml = asAttachment(await readFixture(name), name, type);
    await expectReadAsRaw(name, type, eml);
    await expectReadAsRaw(name, type, atDepth(eml, "forward.eml", 1));
  });

  test("the leaf gets the rebuilt copy, not the bytes the document came in", async () => {
    const original = await readFixture("honest-streamed.xlsx");
    const { result, inputs } = parseRecording(original, MEDIA.xlsx);
    expectOk(await result);
    expect(Buffer.from(inputs[0] as Uint8Array).equals(original)).toBe(false);
  });

  test("every leaf whose golden file is a zip is in ZIP_FAMILY, so it is checked first", async () => {
    for (const { file, parser } of GOLDEN) {
      const bytes = await readFixture(file);
      const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
      expect(ZIP_FAMILY.has(parser.mediaType)).toBe(isZip);
    }
  });
});
