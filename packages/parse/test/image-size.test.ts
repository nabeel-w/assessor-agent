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
