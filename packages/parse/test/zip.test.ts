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

  test("an impossible entry count is a broken limit, not an unreadable file", async () => {
    const zip = buildZip([{ name: "a.txt", data: "a" }]);
    const endAt = zip.byteLength - 22;
    const noZip64 = zip.slice();
    new DataView(noZip64.buffer).setUint16(endAt + 10, 0xffff, true);
    expect(errorCode(await parseBytes(noZip64))).toBe("SECURITY_LIMIT_EXCEEDED");
    // A Zip64 end record and locator whose count is past 2^53.
    const directoryAt = new DataView(zip.buffer).getUint32(endAt + 16, true);
    const zip64 = new Uint8Array(zip.byteLength + 76);
    zip64.set(zip.subarray(0, endAt));
    const view = new DataView(zip64.buffer);
    view.setUint32(endAt, 0x06064b50, true);
    view.setBigUint64(endAt + 4, 44n, true); // the record's size, after these 12 bytes
    view.setBigUint64(endAt + 32, 2n ** 60n, true);
    view.setBigUint64(endAt + 40, BigInt(endAt - directoryAt), true);
    view.setBigUint64(endAt + 48, BigInt(directoryAt), true);
    view.setUint32(endAt + 56, 0x07064b50, true);
    view.setBigUint64(endAt + 64, BigInt(endAt), true);
    zip64.set(zip.subarray(endAt), endAt + 76);
    view.setUint32(endAt + 76 + 12, 0xffffffff, true); // directory size: see the Zip64 record
    expect(errorCode(await parseBytes(zip64))).toBe("SECURITY_LIMIT_EXCEEDED");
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
    "invoice\u202efdp.exe",
    "evil\u0085.txt",
    "evil\u009b.txt",
    "evil\u2066.txt\u2069",
    "evil\u200b.txt",
    "evil\u2028.txt",
    "evil\u2029.txt",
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

  test("a legacy name without the UTF-8 flag is read as code page 437, never as a C1 control", async () => {
    // 0x82 is é in code page 437; 0x81, 0x8D and 0x9D were C1 controls under Windows-1252.
    const zip = buildZip([
      { name: Uint8Array.from([0x63, 0x61, 0x66, 0x82]), data: "x", flags: 0 },
      { name: Uint8Array.from([0x81, 0x8d, 0x9d, 0x2e, 0x74]), data: "y", flags: 0 },
    ]);
    const entries = expectOk(await parseBytes(zip)).entries ?? [];
    expect(entries.map((e) => [e.path, e.status])).toEqual([
      [["café"], "parsed"],
      [["üì¥.t"], "parsed"],
    ]);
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
