import { describe, expect, test } from "bun:test";
import { type MediaType, PARSE_LIMITS, type ParseLimits } from "@aa/core";
import { unzipSync } from "fflate";
import { MEDIA } from "#src/media-types.ts";
import { LEAF_PARSERS, parseFileBytes } from "#src/registry.ts";
import { ExpansionBudget } from "#src/tree/budget.ts";
import { verifyZipContainer } from "#src/zip/verify.ts";
import { canonicalLeaf, isCanonical } from "./support/canonical-leaf.ts";
import { FIXTURES } from "./support/fixtures.ts";
import {
  deflateTail,
  insideSpan,
  STORED_SIZE_SHAPES,
  skipOver,
  streamedTail,
} from "./support/hidden-locals.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { buildZip, concat, dropFirstRecord, nestZip, type ZipSpec } from "./support/zip-builder.ts";

const UNREADABLE = "INTERNAL_PARSE_FAILED";
const LIMIT = "SECURITY_LIMIT_EXCEEDED";

const fixture = (name: string) => (FIXTURES[name] as () => Uint8Array)();
const verify = (bytes: Uint8Array) =>
  verifyZipContainer(bytes, new ExpansionBudget(PARSE_LIMITS, bytes.byteLength));

/** Parses with a canonical-checking stand-in for the DOCX and XLSX leaves registered. */
function parseWithLeaves(bytes: Uint8Array, declared: MediaType, limits?: Partial<ParseLimits>) {
  const leaves = [canonicalLeaf(MEDIA.docx), canonicalLeaf(MEDIA.xlsx)];
  const result = parseFileBytes(
    bytes,
    declared,
    [...LEAF_PARSERS, ...leaves.map((leaf) => leaf.parser)],
    { ...PARSE_LIMITS, ...limits },
  );
  return { result, calls: () => leaves.flatMap((leaf) => leaf.calls) };
}

const HOSTILE: [string, MediaType][] = [
  ["hostile-a-gap.docx", MEDIA.docx],
  ["hostile-b-zip64x2.docx", MEDIA.docx],
  ["hostile-c-eocd.xlsx", MEDIA.xlsx],
  ["hostile-d-descriptor.xlsx", MEDIA.xlsx],
];
const HONEST: [string, MediaType][] = [
  ["honest.docx", MEDIA.docx],
  ["honest-streamed.xlsx", MEDIA.xlsx],
];

describe("the leaf parser reads only the canonical copy of what was checked", () => {
  test.each(HOSTILE)("%s, which a leaf would read differently, is refused", async (name, type) => {
    for (const declared of [MEDIA.zip, type]) {
      const { result, calls } = parseWithLeaves(fixture(name), declared);
      expect(errorCode(await result)).toBe(UNREADABLE);
      expect(calls()).toEqual([]);
    }
    const nested = buildZip([{ name: `a/${name}`, data: fixture(name), method: 0 }]);
    const { result, calls } = parseWithLeaves(nestZip(nested, "b.zip", 1), MEDIA.zip);
    const entries = expectOk(await result).entries ?? [];
    expect(entries.map((entry) => [entry.path, entry.status])).toEqual([
      [["b.zip"], "parsed"],
      [["b.zip", `a/${name}`], "failed"],
    ]);
    expect(calls()).toEqual([]);
  });

  test.each(HONEST)("the canonical copy of %s parses with a leaf as the original", async (name) => {
    const original = fixture(name);
    const verified = verify(original);
    if (!verified.ok) throw new Error(verified.error.code);
    const canonical = verified.value.bytes;
    expect(verified.value.unlisted).toEqual([]);
    expect(canonical.byteLength).toBeLessThanOrEqual(original.byteLength);
    expect(isCanonical(canonical)).toBe(true);
    expect(unzipSync(canonical)).toEqual(unzipSync(original));
    const { result, calls } = parseWithLeaves(original, MEDIA.zip);
    expect(expectOk(await result).segments).toEqual([{ text: "document" }]);
    expect(calls()).toHaveLength(1);
  });

  test("writes no extra field, no data-descriptor flag and no comment", () => {
    const verified = verify(fixture("honest-streamed.xlsx"));
    if (!verified.ok) throw new Error(verified.error.code);
    const bytes = verified.value.bytes;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.byteLength - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 20, true)).toBe(0);
    let at = 0;
    for (let i = 0; i < view.getUint16(end + 10, true); i++) {
      expect(view.getUint32(at, true)).toBe(0x04034b50);
      expect(view.getUint16(at + 6, true) & 0x0008).toBe(0);
      expect(view.getUint16(at + 28, true)).toBe(0);
      at += 30 + view.getUint16(at + 26, true) + view.getUint32(at + 18, true);
    }
    expect(at).toBe(view.getUint32(end + 16, true));
  });

  test("is smaller than an input with extra fields, gaps and a comment", () => {
    const original = fixture("honest-streamed.xlsx");
    const verified = verify(original);
    expect(verified.ok && verified.value.bytes.byteLength < original.byteLength).toBe(true);
  });
});

/** The parts that make a zip sniff as DOCX, then any `more`. */
const docx = (...more: ZipSpec[]) =>
  buildZip([
    { name: "[Content_Types].xml", data: "<Types/>" },
    { name: "_rels/.rels", data: "<Relationships/>" },
    { name: "word/document.xml", data: "<w:document/>" },
    ...more,
  ]);

/** `bytes` with the 8, 16 or 32-bit field at `at` set to `value`. */
function patched(bytes: Uint8Array, edits: readonly [number, number, 8 | 16 | 32][]): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  for (const [at, value, bits] of edits) {
    if (bits === 8) view.setUint8(at, value);
    else if (bits === 16) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
  }
  return out;
}

/** Where the local header of entry `index` of a zip that `buildZip` wrote starts. */
const localAt = (bytes: Uint8Array, index: number) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  let at = 0;
  for (let i = 0; i < index; i++) {
    at += 30 + view.getUint16(at + 26, true) + view.getUint32(at + 18, true);
  }
  return at;
};

const firstCentral = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset).getUint32(bytes.byteLength - 6, true);

describe("zip layouts no honest writer produces are refused", () => {
  const base = docx();
  const central = firstCentral(base);
  const nonAscii = docx({ name: "café.xml", data: "x" });
  const cases: [string, Uint8Array][] = [
    ["a local header that adds a data descriptor", patched(base, [[6, 0x0808, 16]])],
    ["a local header that adds encryption", patched(base, [[6, 0x0801, 16]])],
    [
      "a local header whose UTF-8 flag differs on a name past ASCII",
      patched(nonAscii, [[localAt(nonAscii, 3) + 6, 0, 16]]),
    ],
    ["a local header whose method differs", patched(base, [[8, 0, 16]])],
    ["a local header whose name differs", patched(base, [[30, 0x5c, 8]])],
    ["a local header whose CRC differs", patched(base, [[14, 1, 32]])],
    ["a local compressed size short of the central one", patched(base, [[18, 1, 32]])],
    ["a local uncompressed size other than the central one", patched(base, [[22, 1, 32]])],
    [
      "a deflated entry flagged for a data descriptor with central sizes 0",
      patched(base, [
        [6, 0x0808, 16],
        [central + 8, 0x0808, 16],
        [central + 20, 0, 32],
        [central + 24, 0, 32],
      ]),
    ],
    [
      "a deflated entry with no compressed bytes",
      patched(base, [
        [central + 20, 0, 32],
        [central + 24, 0, 32],
      ]),
    ],
    ["two records with one name", docx({ name: "word/document.xml", data: "<w:document/>" })],
    [
      "a second end record in the comment of the first",
      concat([
        patched(base, [[base.byteLength - 2, 22, 16]]),
        patched(base.subarray(-22), [[20, 0xffff, 16]]),
      ]),
    ],
    [
      "bytes between the directory and the end record",
      concat([base.subarray(0, -22), new Uint8Array(4), base.subarray(-22)]),
    ],
  ];

  test.each(cases)("%s", async (_, bytes) => {
    const { result, calls } = parseWithLeaves(bytes, MEDIA.docx);
    expect(errorCode(await result)).toBe(UNREADABLE);
    expect(calls()).toEqual([]);
  });

  test.each([
    ["a stored entry whose local size stops short of its central span", insideSpan],
    ["a deflated entry whose central span runs past its stream", deflateTail],
    ["an unlisted record whose data runs over a listed entry", skipOver],
    ["a streamed entry whose stream ends inside its span", streamedTail],
    ...Object.entries(STORED_SIZE_SHAPES),
  ])("%s, which hides a record a streaming reader finds", (_, build) => {
    expect(errorCode(verify(build()))).toBe(UNREADABLE);
  });

  test("an honest DOCX built the same way passes", async () => {
    expect(errorCode(await parseWithLeaves(base, MEDIA.docx).result)).toBe("ok");
  });

  test("local flags may differ from the central ones in the bits no reader takes from them", async () => {
    // Deflate options (bits 1 and 2), and the UTF-8 flag on an all-ASCII name.
    for (const flags of [0x0806, 0x0000, 0x0002]) {
      const bytes = patched(base, [[6, flags, 16]]);
      expect(errorCode(await parseWithLeaves(bytes, MEDIA.docx).result)).toBe("ok");
      expect(
        errorCode(await parseBytes(patched(buildZip([{ name: "a.txt" }]), [[6, flags, 16]]))),
      ).toBe("ok");
    }
  });
});

describe("files a document holds outside its package are listed, unread", () => {
  const payload: ZipSpec = { name: "payload.exe", data: "MZ" };

  test("at the top, beside the leaf's own text", async () => {
    const { result, calls } = parseWithLeaves(
      docx(payload, { name: "docProps/app.xml" }),
      MEDIA.zip,
    );
    expect(expectOk(await result)).toEqual({
      mediaType: MEDIA.docx,
      declaredMediaType: MEDIA.zip,
      segments: [{ text: "document" }],
      entries: [
        { path: ["payload.exe"], status: "unsupported", mediaType: MEDIA.unknown, segments: [] },
      ],
    });
    expect(calls()).toHaveLength(1);
  });

  test("under the label and signature folders, unless they are those parts", async () => {
    const hidden = [
      "docMetadata/payload.exe",
      "_xmlsignatures/payload.exe",
      "_xmlsignatures/a/b.xml",
    ];
    const parts = ["docMetadata/LabelInfo.xml", "_xmlsignatures/sig1.xml"];
    const named = [...hidden, ...parts, "_xmlsignatures/_rels/origin.sigs.rels"];
    const { result } = parseWithLeaves(docx(...named.map((name) => ({ name }))), MEDIA.zip);
    const entries = expectOk(await result).entries ?? [];
    expect(entries.map((entry) => [entry.path, entry.status])).toEqual(
      hidden.map((name) => [[name], "unsupported"]),
    );
  });

  test("with local records its directory does not list, recorded as refused", async () => {
    const hidden = buildZip([
      { name: "hidden.exe", data: "MZ" },
      { name: "[Content_Types].xml", data: "<Types/>" },
      { name: "word/document.xml", data: "<w:document/>" },
    ]);
    const { result, calls } = parseWithLeaves(dropFirstRecord(hidden), MEDIA.zip);
    expect(expectOk(await result).entries).toEqual([
      { path: ["hidden.exe"], status: "refused", mediaType: MEDIA.unknown, segments: [] },
    ]);
    expect(calls()).toHaveLength(1);
  });

  test("inside a zip, and under a placeholder if its name is unsafe", async () => {
    const inner = docx(payload, { name: "../escape.txt" });
    const { result } = parseWithLeaves(buildZip([{ name: "r.docx", data: inner }]), MEDIA.zip);
    const entries = expectOk(await result).entries ?? [];
    expect(entries.map((entry) => [entry.path, entry.status, entry.nameWithheld])).toEqual([
      [["r.docx"], "parsed", undefined],
      [["r.docx", "payload.exe"], "unsupported", undefined],
      [["r.docx", "entry-2"], "unsupported", true],
    ]);
  });

  test("at the nesting limit, a document that holds other files is a broken limit", async () => {
    const deep = (inner: Uint8Array) =>
      nestZip(buildZip([{ name: "r.docx", data: inner }]), "z.zip", 2);
    expect(errorCode(await parseWithLeaves(deep(docx()), MEDIA.zip).result)).toBe("ok");
    expect(errorCode(await parseWithLeaves(deep(docx(payload)), MEDIA.zip).result)).toBe(LIMIT);
  });

  test("a sensitivity label and a signature are package parts: a labelled DOCX parses at depth", async () => {
    const label = { name: "docMetadata/LabelInfo.xml", data: "<clbl:labelList/>" };
    const signed = docx(label, { name: "_xmlsignatures/origin.sigs", data: "" });
    const deep = nestZip(buildZip([{ name: "r.docx", data: signed }]), "z.zip", 2);
    const { result, calls } = parseWithLeaves(deep, MEDIA.zip);
    const entries = expectOk(await result).entries ?? [];
    expect(entries.map((entry) => [entry.path, entry.status])).toEqual([
      [["z.zip"], "parsed"],
      [["z.zip", "z.zip"], "parsed"],
      [["z.zip", "z.zip", "r.docx"], "parsed"],
    ]);
    expect(calls()).toHaveLength(1);
  });
});
