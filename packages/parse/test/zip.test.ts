import { describe, expect, test } from "bun:test";
import { MEDIA } from "#src/media-types.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { SAMPLE_TEXT, sampleMsg } from "./support/samples.ts";
import { buildZip, nestZip } from "./support/zip-builder.ts";

const leaf = buildZip([{ name: "deep.txt", data: SAMPLE_TEXT }]);

describe("zip: entries", () => {
  test("returns each file with its path, type, size and text; folders are skipped", async () => {
    const zip = buildZip([
      { name: "docs/", data: "" },
      { name: "docs/policy.txt", data: SAMPLE_TEXT },
      { name: "stored.txt", data: "stored", method: 0 },
    ]);
    const output = expectOk(await parseBytes(zip, MEDIA.zip));
    expect(output).toEqual({
      mediaType: MEDIA.zip,
      segments: [],
      entries: [
        {
          path: ["docs/policy.txt"],
          status: "parsed",
          mediaType: MEDIA.text,
          sizeBytes: SAMPLE_TEXT.length,
          segments: [{ text: SAMPLE_TEXT, lineStart: 1, lineEnd: 2 }],
        },
        {
          path: ["stored.txt"],
          status: "parsed",
          mediaType: MEDIA.text,
          sizeBytes: 6,
          segments: [{ text: "stored", lineStart: 1, lineEnd: 1 }],
        },
      ],
    });
  });

  test("opens archives and messages inside, each path from the outside in", async () => {
    const inner = buildZip([{ name: "mail/evidence.msg", data: sampleMsg() }]);
    const output = expectOk(await parseBytes(buildZip([{ name: "inner.zip", data: inner }])));
    expect(output.entries?.map((e) => [e.path, e.mediaType])).toEqual([
      [["inner.zip"], MEDIA.zip],
      [["inner.zip", "mail/evidence.msg"], MEDIA.msg],
      [["inner.zip", "mail/evidence.msg", "note.txt"], MEDIA.text],
    ]);
  });

  test("records an entry's wrong extension and parses what it is", async () => {
    const zip = buildZip([{ name: "invoice.pdf", data: SAMPLE_TEXT }]);
    const [entry] = expectOk(await parseBytes(zip)).entries ?? [];
    expect(entry).toMatchObject({
      mediaType: MEDIA.text,
      declaredMediaType: MEDIA.pdf,
      status: "parsed",
    });
  });

  test("records encrypted entries, links and unknown methods without reading them", async () => {
    const zip = buildZip([
      { name: "secret.txt", data: "x", flags: 0x0801 },
      { name: "link", data: "/etc/passwd", unixMode: 0o120777 },
      { name: "odd.bin", data: "x", method: 99 },
    ]);
    const entries = expectOk(await parseBytes(zip)).entries ?? [];
    expect(entries.map((e) => [e.path[0], e.status, e.sizeBytes])).toEqual([
      ["secret.txt", "unsupported", undefined],
      ["link", "unsupported", undefined],
      ["odd.bin", "unsupported", undefined],
    ]);
  });

  test("records an entry whose data is corrupt as failed and goes on", async () => {
    const zip = buildZip([
      { name: "short.txt", data: "abc", method: 0, declaredSize: 4 },
      { name: "ok.txt", data: "ok" },
    ]);
    const entries = expectOk(await parseBytes(zip)).entries ?? [];
    expect(entries.map((e) => [e.path[0], e.status])).toEqual([
      ["short.txt", "failed"],
      ["ok.txt", "parsed"],
    ]);
  });

  test("refuses a zip whose directory is cut or out of bounds", async () => {
    const zip = buildZip([{ name: "a.txt", data: "a" }]);
    expect(errorCode(await parseBytes(zip.subarray(0, zip.byteLength - 4)))).toBe(
      "INTERNAL_PARSE_FAILED",
    );
    const lying = zip.slice();
    new DataView(lying.buffer).setUint32(lying.byteLength - 6, 1_000_000, true);
    expect(errorCode(await parseBytes(lying))).toBe("INTERNAL_PARSE_FAILED");
  });
});

describe("zip: unsafe names are refused, never read or named", () => {
  const unsafe = [
    "../evil.txt",
    "a/../../evil.txt",
    "/etc/passwd",
    "C:/Windows/evil.txt",
    "c:evil.txt",
    "a\\..\\evil.txt",
    "evil\u0000.txt",
    "evil\u001f.txt",
    "./a.txt",
    "a//b.txt",
    "\uff0e\uff0e/evil.txt",
    "a\uff0fb\uff3c..\uff3cevil.txt",
  ];

  test.each(unsafe.map((name) => [JSON.stringify(name), name]))("%s", async (_label, name) => {
    // A bomb behind the unsafe name: had it been read, the parse would break a limit.
    const zip = buildZip([{ name, data: "x", declaredSize: 4_000_000_000 }]);
    const output = expectOk(await parseBytes(zip));
    expect(output.entries).toEqual([
      { path: ["entry-1"], status: "refused", mediaType: MEDIA.unknown, segments: [] },
    ]);
  });

  test("a name that is not UTF-8 despite the UTF-8 flag is refused", async () => {
    const zip = buildZip([{ name: Uint8Array.from([0x61, 0xff, 0x62]), data: "x" }]);
    expect(expectOk(await parseBytes(zip)).entries?.[0]?.status).toBe("refused");
  });

  test("a legacy name without the UTF-8 flag is read as Windows-1252", async () => {
    const zip = buildZip([
      { name: Uint8Array.from([0x63, 0x61, 0x66, 0xe9]), data: "x", flags: 0 },
    ]);
    expect(expectOk(await parseBytes(zip)).entries?.[0]?.path).toEqual(["café"]);
  });
});

describe("zip: nesting depth", () => {
  test("opens archives three levels deep", async () => {
    const output = expectOk(await parseBytes(nestZip(leaf, "level.zip", 2)));
    expect(output.entries?.at(-1)?.path).toEqual(["level.zip", "level.zip", "deep.txt"]);
  });

  test("refuses the whole file when an archive sits deeper than the limit", async () => {
    expect(errorCode(await parseBytes(nestZip(leaf, "level.zip", 3)))).toBe(
      "SECURITY_LIMIT_EXCEEDED",
    );
    expect(
      errorCode(await parseBytes(nestZip(leaf, "level.zip", 2), MEDIA.zip, { maxNestingDepth: 2 })),
    ).toBe("SECURITY_LIMIT_EXCEEDED");
  });
});
