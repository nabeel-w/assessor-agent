import { describe, expect, test } from "bun:test";
import { MB, ok, PARSE_LIMITS, type ParseLimits, type ParserPort } from "@aa/core";
import { unzipSync } from "fflate";
import { MEDIA, ZIP_FAMILY } from "#src/media-types.ts";
import { LEAF_PARSERS, parseFileBytes } from "#src/registry.ts";
import { errorCode, expectOk } from "./support/parse.ts";
import { buildZip, repeatLastRecord, type ZipSpec } from "./support/zip-builder.ts";

const LIMIT = "SECURITY_LIMIT_EXCEEDED";
const UNREADABLE = "INTERNAL_PARSE_FAILED";

/**
 * A stand-in for a DOCX leaf parser built on JSZip (P2-T3's mammoth): it inflates every part,
 * with no stop at the declared size, so whatever reaches it must already have been checked.
 */
function inflateAllLeaf() {
  const calls: number[] = [];
  const parser: ParserPort = {
    mediaType: MEDIA.docx,
    async parse(bytes) {
      const parts = unzipSync(bytes);
      calls.push(Object.values(parts).reduce((n, part) => n + part.byteLength, 0));
      return ok({ mediaType: MEDIA.docx, segments: [{ text: "document" }] });
    },
  };
  return { parser, calls };
}

const parseWithDocx = (bytes: Uint8Array, declared: string, limits: Partial<ParseLimits> = {}) => {
  const leaf = inflateAllLeaf();
  const result = parseFileBytes(bytes, declared, [...LEAF_PARSERS, leaf.parser], {
    ...PARSE_LIMITS,
    ...limits,
  });
  return { result, calls: leaf.calls };
};

/** The parts that make a zip sniff as DOCX, with `document` as `word/document.xml`. */
const docxParts = (document: Omit<ZipSpec, "name">): ZipSpec[] => [
  { name: "[Content_Types].xml", data: "<Types/>" },
  { name: "_rels/.rels", data: "<Relationships/>" },
  { name: "word/document.xml", ...document },
];

const body = (characters: number) =>
  `<w:document><w:t>${"a".repeat(characters)}</w:t></w:document>`;
const benign = buildZip(docxParts({ data: "<w:document><w:t>Policy</w:t></w:document>" }));
/** About 1000:1, the review's bomb at a test's size. */
const bomb = buildZip(docxParts({ data: body(5 * MB) }));

describe("zip-based documents pass the zip checks before their leaf parser", () => {
  test("every zip-based type is in the family", () => {
    expect([...ZIP_FAMILY]).toEqual([MEDIA.docx, MEDIA.xlsx, MEDIA.pptx]);
  });

  test("a well-formed DOCX reaches its leaf, claimed as a zip or as a DOCX", async () => {
    for (const declared of [MEDIA.zip, MEDIA.docx]) {
      const { result, calls } = parseWithDocx(benign, declared);
      expect(expectOk(await result).mediaType).toBe(MEDIA.docx);
      expect(calls).toHaveLength(1);
    }
  });

  test("a DOCX-shaped bomb never reaches the leaf, claimed as a zip or as a DOCX", async () => {
    expect(bomb.byteLength).toBeLessThan(10_000);
    for (const declared of [MEDIA.zip, MEDIA.docx]) {
      const { result, calls } = parseWithDocx(bomb, declared);
      expect(errorCode(await result)).toBe(LIMIT);
      expect(calls).toHaveLength(0);
    }
  });

  test("measures real sizes: a part that inflates past its declared size is a broken limit", async () => {
    const lying = buildZip(docxParts({ data: body(200_000), declaredSize: 1_000 }));
    const { result, calls } = parseWithDocx(lying, MEDIA.zip);
    expect(errorCode(await result)).toBe(LIMIT);
    expect(calls).toHaveLength(0);
  });

  test("draws on the same byte budget as the rest of the tree", async () => {
    const { result, calls } = parseWithDocx(benign, MEDIA.zip, { maxTotalUncompressedBytes: 50 });
    expect(errorCode(await result)).toBe(LIMIT);
    expect(calls).toHaveLength(0);
  });

  test("holds a DOCX inside a zip to the same checks, at depth", async () => {
    const nested = (inner: Uint8Array) => buildZip([{ name: "a/report.docx", data: inner }]);
    const good = parseWithDocx(nested(benign), MEDIA.zip);
    const entry = expectOk(await good.result).entries?.[0];
    expect(entry).toMatchObject({
      path: ["a/report.docx"],
      mediaType: MEDIA.docx,
      status: "parsed",
    });
    expect(good.calls).toHaveLength(1);
    const bad = parseWithDocx(nested(nested(bomb)), MEDIA.zip);
    expect(errorCode(await bad.result)).toBe(LIMIT);
    expect(bad.calls).toHaveLength(0);
  });

  test("refuses a DOCX whose parts overlap, and one it cannot measure", async () => {
    const overlapping = repeatLastRecord(buildZip(docxParts({ data: body(100_000) })), 50);
    const shared = parseWithDocx(overlapping, MEDIA.zip);
    expect(errorCode(await shared.result)).toBe(LIMIT);
    expect(shared.calls).toHaveLength(0);
    const parts = docxParts({ data: "<w:document/>" });
    const encrypted = buildZip([...parts, { name: "x.bin", data: "x", flags: 0x0801 }]);
    const unreadable = parseWithDocx(encrypted, MEDIA.docx);
    expect(errorCode(await unreadable.result)).toBe(UNREADABLE);
    expect(unreadable.calls).toHaveLength(0);
  });
});
