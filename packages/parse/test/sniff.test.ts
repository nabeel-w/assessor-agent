import { describe, expect, test } from "bun:test";
import { MediaType } from "@aa/core";
import fc from "fast-check";
import { MEDIA, mediaTypeForName } from "#src/media-types.ts";
import { resolveMediaType, sniffMediaType } from "#src/sniff.ts";
import { SAMPLES } from "./support/samples.ts";
import { buildZip } from "./support/zip-builder.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const parsesAll = () => true;

describe("sniffMediaType", () => {
  test.each(SAMPLES.map((s) => [s.mediaType, s.bytes] as const))(
    "knows %s by its bytes",
    (type, bytes) => {
      expect(sniffMediaType(bytes)).toBe(type);
    },
  );

  test("tells a plain zip from Office files by the central directory, not the first bytes", () => {
    expect(sniffMediaType(buildZip([{ name: "word/document.xml", data: "x" }]))).toBe(MEDIA.zip);
    expect(sniffMediaType(encode("PK\x03\x04 not really a zip"))).toBe(MEDIA.zip);
  });

  test("finds a PDF header within the first 1024 bytes only", () => {
    expect(sniffMediaType(encode(`${" ".repeat(100)}%PDF-1.4`))).toBe(MEDIA.pdf);
    expect(sniffMediaType(encode(`${" ".repeat(1100)}%PDF-1.4`))).toBe(MEDIA.text);
  });

  test("needs a whole header block, with an origin header, to call text a message", () => {
    expect(sniffMediaType(encode("Received: x\nSubject: y\n\nbody"))).toBe(MEDIA.eml);
    expect(sniffMediaType(encode("Subject: y\nDate: z\n\nno origin header"))).toBe(MEDIA.text);
    expect(sniffMediaType(encode("From: a\nnot a header line\n\nbody"))).toBe(MEDIA.text);
    expect(sniffMediaType(encode("From: a\n  folded\nTo: b\n\nbody"))).toBe(MEDIA.eml);
  });

  test("calls binary and invalid UTF-8 unknown, and an empty file text", () => {
    expect(sniffMediaType(Uint8Array.from([0x00, 0x01, 0x02]))).toBe(MEDIA.unknown);
    expect(sniffMediaType(Uint8Array.from([0xc3, 0x28]))).toBe(MEDIA.unknown);
    expect(sniffMediaType(new Uint8Array())).toBe(MEDIA.text);
    expect(sniffMediaType(Uint8Array.from([0xff, 0xfe, 0x61, 0x00]))).toBe(MEDIA.text);
  });

  test("a compound file without Outlook streams is not a message", () => {
    const cfb = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    expect(sniffMediaType(cfb)).toBe(MEDIA.cfb);
  });

  test("never throws and always returns a valid media type", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), (bytes) => {
        expect(MediaType.safeParse(sniffMediaType(bytes)).success).toBe(true);
      }),
      { numRuns: 2_000 },
    );
  });
});

describe("resolveMediaType: wrong extensions", () => {
  const claims = SAMPLES.flatMap((sample) =>
    SAMPLES.filter((other) => other.mediaType !== sample.mediaType).map(
      (other) => [sample.mediaType, other.extension, sample.bytes] as const,
    ),
  );

  test.each(claims)(
    "%s named .%s is parsed as what it is, the claim recorded",
    (type, extension, bytes) => {
      const declared = mediaTypeForName(`evidence.${extension}`);
      expect(resolveMediaType(bytes, declared, parsesAll)).toEqual({
        mediaType: type,
        declaredMediaType: declared as string,
      });
    },
  );

  test("a matching claim, no claim and octet-stream record nothing", () => {
    for (const sample of SAMPLES) {
      for (const declared of [sample.mediaType, undefined, MEDIA.unknown]) {
        expect(resolveMediaType(sample.bytes, declared, parsesAll)).toEqual({
          mediaType: sample.mediaType,
        });
      }
    }
  });

  test("a claim narrows plain text only to a text subtype a parser exists for", () => {
    const text = encode("a,b\n1,2\n");
    expect(resolveMediaType(text, MEDIA.csv, parsesAll)).toEqual({ mediaType: MEDIA.csv });
    expect(resolveMediaType(text, MEDIA.csv, () => false)).toEqual({ mediaType: MEDIA.text });
    expect(resolveMediaType(text, MEDIA.pdf, parsesAll)).toEqual({
      mediaType: MEDIA.text,
      declaredMediaType: MEDIA.pdf,
    });
  });
});

describe("mediaTypeForName", () => {
  test("reads the last extension, case-insensitively", () => {
    expect(mediaTypeForName("Report.Final.DOCX")).toBe(MEDIA.docx);
    expect(mediaTypeForName("archive.tar.zip")).toBe(MEDIA.zip);
    expect(mediaTypeForName("no-extension")).toBeUndefined();
    expect(mediaTypeForName("unknown.xyz")).toBeUndefined();
  });
});
