import { describe, expect, test } from "bun:test";
import { PARSE_LIMITS } from "@aa/core";
import fc from "fast-check";
import { MEDIA, OCR_MEDIA_TYPES } from "#src/media-types.ts";
import { checkImageSize } from "#src/ocr/image-size.ts";
import { readFixture } from "./support/fixtures.ts";
import { fuzzInputs } from "./support/mutate.ts";
import { errorCode } from "./support/parse.ts";

const size = (mediaType: string, bytes: Uint8Array) =>
  checkImageSize(mediaType, bytes, PARSE_LIMITS);

/** A JPEG made of marker segments only: SOI, then each `[marker, body]`, then SOS. */
function jpeg(...segments: [number, number[]][]): Uint8Array {
  const parts = segments.flatMap(([marker, body]) => {
    const length = body.length + 2;
    return [0xff, marker, length >> 8, length & 0xff, ...body];
  });
  return Uint8Array.from([0xff, 0xd8, ...parts, 0xff, 0xda, 0, 2]);
}

/** A start-of-frame body: precision, height, width, one component. */
const frame = (width: number, height: number) => [
  8,
  height >> 8,
  height & 0xff,
  width >> 8,
  width & 0xff,
  1,
  1,
  0x11,
  0,
];

/** A little-endian TIFF whose first IFD holds these LONG `[tag, value]` entries, in order. */
function tiff(...entries: [number, number][]): Uint8Array {
  const bytes = new Uint8Array(8 + 2 + entries.length * 12 + 4);
  const data = new DataView(bytes.buffer);
  bytes.set([0x49, 0x49, 42, 0]);
  data.setUint32(4, 8, true);
  data.setUint16(8, entries.length, true);
  entries.forEach(([tag, value], i) => {
    const at = 10 + i * 12;
    data.setUint16(at, tag, true);
    data.setUint16(at + 2, 4, true);
    data.setUint32(at + 4, 1, true);
    data.setUint32(at + 8, value, true);
  });
  return bytes;
}

const WIDTH = 256;
const LENGTH = 257;

describe("image sizes from headers", () => {
  test("reads the PNG and TIFF fixtures' sizes", async () => {
    expect(size(MEDIA.png, await readFixture("sample.png"))).toEqual({
      ok: true,
      value: { width: 444, height: 105 },
    });
    expect(size(MEDIA.tiff, await readFixture("sample.tif"))).toEqual({
      ok: true,
      value: { width: 444, height: 105 },
    });
  });

  test("reads a JPEG frame after other segments, and the largest of several", () => {
    const app0 = [0x4a, 0x46, 0x49, 0x46, 0];
    expect(size(MEDIA.jpeg, jpeg([0xe0, app0], [0xc0, frame(640, 480)]))).toEqual({
      ok: true,
      value: { width: 640, height: 480 },
    });
    const two = jpeg([0xc0, frame(100, 50)], [0xc2, frame(80, 7_000)]);
    expect(size(MEDIA.jpeg, two)).toEqual({ ok: true, value: { width: 100, height: 7_000 } });
  });

  test("a JPEG with no frame, a frame of height 0 or a broken segment is unreadable", () => {
    expect(errorCode(size(MEDIA.jpeg, jpeg([0xe0, [1, 2]])))).toBe("INTERNAL_PARSE_FAILED");
    expect(errorCode(size(MEDIA.jpeg, jpeg([0xc0, frame(10, 0)])))).toBe("INTERNAL_PARSE_FAILED");
    const truncated = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00]);
    expect(errorCode(size(MEDIA.jpeg, truncated))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a picture over the side or pixel limit breaks a parse limit", () => {
    const wide = jpeg([0xc0, frame(PARSE_LIMITS.maxImageSide + 1, 1)]);
    expect(errorCode(size(MEDIA.jpeg, wide))).toBe("SECURITY_LIMIT_EXCEEDED");
    const large = jpeg([0xc0, frame(10_000, 2_001)]);
    expect(errorCode(size(MEDIA.jpeg, large))).toBe("SECURITY_LIMIT_EXCEEDED");
  });

  test("a TIFF without both size tags, or BigTIFF, is unreadable", async () => {
    const tiff = await readFixture("sample.tif");
    const noLength = tiff.slice();
    new DataView(noLength.buffer).setUint16(10 + 12, 300, true);
    expect(errorCode(size(MEDIA.tiff, noLength))).toBe("INTERNAL_PARSE_FAILED");
    const bigTiff = tiff.slice();
    bigTiff[2] = 43;
    expect(errorCode(size(MEDIA.tiff, bigTiff))).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a TIFF that gives a size tag twice is unreadable, whichever value comes first", () => {
    expect(size(MEDIA.tiff, tiff([WIDTH, 100], [LENGTH, 100]))).toEqual({
      ok: true,
      value: { width: 100, height: 100 },
    });
    const orders = [
      tiff([WIDTH, 8_000], [LENGTH, 8_000], [WIDTH, 100], [LENGTH, 100]),
      tiff([WIDTH, 100], [LENGTH, 100], [WIDTH, 8_000], [LENGTH, 8_000]),
      tiff([WIDTH, 100], [WIDTH, 8_000], [LENGTH, 100]),
      tiff([WIDTH, 100], [LENGTH, 8_000], [LENGTH, 100]),
    ];
    for (const bytes of orders) {
      expect(errorCode(size(MEDIA.tiff, bytes))).toBe("INTERNAL_PARSE_FAILED");
    }
  });

  test("a JPEG with a marker no decoder accepts before the scan is unreadable", () => {
    // A stuffed FF 00 walked as a segment would hide the large frame and show only the small one.
    const hidden = Uint8Array.from([
      ...[0xff, 0xd8, 0xff, 0x00, 0x00, 13, 0xff, 0xc0, 0x00, 11],
      ...frame(10_000, 10_000),
      ...[0xff, 0xc0, 0x00, 11, ...frame(8, 8), 0xff, 0xda, 0, 2],
    ]);
    expect(errorCode(size(MEDIA.jpeg, hidden))).toBe("INTERNAL_PARSE_FAILED");
    for (const marker of [0x00, 0x02, 0xbf, 0xd8, 0xd9, 0xde, 0xdf, 0xf0, 0xfd]) {
      const bytes = jpeg([marker, [0, 0]], [0xc0, frame(8, 8)]);
      expect(errorCode(size(MEDIA.jpeg, bytes))).toBe("INTERNAL_PARSE_FAILED");
    }
    for (const marker of [0xdb, 0xdd, 0xe1, 0xef, 0xfe, 0xc4, 0xcc]) {
      const bytes = jpeg([marker, [0, 0]], [0xc0, frame(8, 8)]);
      expect(size(MEDIA.jpeg, bytes)).toEqual({ ok: true, value: { width: 8, height: 8 } });
    }
  });

  test("never throws on garbage or mutated headers (fast-check)", async () => {
    const seeds = [await readFixture("sample.png"), await readFixture("sample.tif")];
    const inputs = fc.oneof(...seeds.map(fuzzInputs), fc.uint8Array({ maxLength: 64 }));
    fc.assert(
      fc.property(inputs, fc.constantFrom(...OCR_MEDIA_TYPES), (bytes, mediaType) => {
        const result = size(mediaType, bytes);
        if (result.ok) {
          expect(result.value.width * result.value.height).toBeLessThanOrEqual(
            PARSE_LIMITS.maxImagePixels,
          );
        } else {
          expect(["INTERNAL_PARSE_FAILED", "SECURITY_LIMIT_EXCEEDED"]).toContain(result.error.code);
        }
      }),
      { numRuns: 500 },
    );
  });
});
