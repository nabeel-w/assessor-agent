import { describe, expect, test } from "bun:test";
import { MB, PARSE_LIMITS, type ParseLimits } from "@aa/core";
import { PASS_THROUGH_GUARD } from "#src/leaf.ts";
import { MEDIA, ZIP_DOCUMENTS, ZIP_FAMILY } from "#src/media-types.ts";
import { CONTAINER_PARSERS, LEAF_PARSERS, parseFileBytes } from "#src/registry.ts";
import { ExpansionBudget } from "#src/tree/budget.ts";
import { parseResolved } from "#src/tree/walk.ts";
import { canonicalLeaf } from "./support/canonical-leaf.ts";
import { errorCode, expectOk } from "./support/parse.ts";
import { buildZip, repeatLastRecord, type ZipSpec } from "./support/zip-builder.ts";

const LIMIT = "SECURITY_LIMIT_EXCEEDED";
const UNREADABLE = "INTERNAL_PARSE_FAILED";

const parseWithDocx = (bytes: Uint8Array, declared: string, limits: Partial<ParseLimits> = {}) => {
  const leaf = canonicalLeaf(MEDIA.docx);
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
  test("every zip-based type the sniffer knows is in the family, and its leaf gets the copy", async () => {
    expect([...ZIP_FAMILY]).toEqual([MEDIA.docx, MEDIA.xlsx, MEDIA.pptx]);
    for (const { mediaType, marker } of ZIP_DOCUMENTS) {
      const leaf = canonicalLeaf(mediaType);
      const parts = [
        { name: "[Content_Types].xml", data: "<Types/>" },
        { name: marker, data: "" },
      ];
      const result = await parseFileBytes(buildZip(parts), MEDIA.zip, [leaf.parser]);
      expect(expectOk(result).mediaType).toBe(mediaType);
      expect(leaf.calls).toHaveLength(1);
    }
  });

  test("a leaf for a zip-based type missing from the family is still held to the zip checks", async () => {
    // An ODT leaf the family does not list: its zip signature alone sends it through the checks.
    const odt = "application/vnd.oasis.opendocument.text";
    expect(ZIP_FAMILY.has(odt)).toBe(false);
    const parse = (bytes: Uint8Array) => {
      const leaf = canonicalLeaf(odt);
      const walk = {
        budget: new ExpansionBudget(PARSE_LIMITS, bytes.byteLength),
        containers: CONTAINER_PARSERS,
        leaves: new Map([[odt, leaf.parser]]),
        leafContext: { guard: PASS_THROUGH_GUARD, limits: PARSE_LIMITS },
      };
      return { result: parseResolved(bytes, { mediaType: odt }, walk, []), calls: leaf.calls };
    };
    const honest = parse(buildZip([{ name: "content.xml", data: "<office:document/>" }]));
    expect(errorCode(await honest.result)).toBe("ok");
    expect(honest.calls).toHaveLength(1);
    const bombed = parse(bomb);
    expect(errorCode(await bombed.result)).toBe(LIMIT);
    expect(bombed.calls).toHaveLength(0);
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
