import { crc32 } from "node:zlib";
import { GLYPH_HEIGHT, GLYPH_WIDTH, glyph } from "./pixel-font.ts";

/** Pixels per font cell, blank cells between glyphs and lines, and the margin around the text. */
const SCALE = 3;
const LETTER_GAP = 1;
const LINE_GAP = 5;
const MARGIN = 8;

/** A one-bit picture: `ink[y][x]` is true for a black pixel. */
export interface Bitmap {
  readonly width: number;
  readonly height: number;
  readonly ink: readonly (readonly boolean[])[];
}

/** Draws `lines` in the pixel font, black on white, deterministically. */
export function drawText(lines: readonly string[]): Bitmap {
  const cellsWide = Math.max(...lines.map((line) => line.length * (GLYPH_WIDTH + LETTER_GAP)));
  const cellsHigh = lines.length * (GLYPH_HEIGHT + LINE_GAP) - LINE_GAP;
  const width = (cellsWide + 2 * MARGIN) * SCALE;
  const height = (cellsHigh + 2 * MARGIN) * SCALE;
  const ink = Array.from({ length: height }, () => new Array<boolean>(width).fill(false));
  lines.forEach((line, row) => {
    [...line].forEach((char, column) => {
      glyph(char).forEach((cells, gy) => {
        [...cells].forEach((cell, gx) => {
          if (cell !== "#") return;
          const top = (MARGIN + row * (GLYPH_HEIGHT + LINE_GAP) + gy) * SCALE;
          const left = (MARGIN + column * (GLYPH_WIDTH + LETTER_GAP) + gx) * SCALE;
          for (let dy = 0; dy < SCALE; dy++) ink[top + dy]?.fill(true, left, left + SCALE);
        });
      });
    });
  });
  return { width, height, ink };
}

/** Rows of 1-bit grey samples, eight pixels to a byte, most significant first; 0 is black. */
function packedRows(bitmap: Bitmap): Uint8Array[] {
  return bitmap.ink.map((row) => {
    const packed = new Uint8Array(Math.ceil(bitmap.width / 8)).fill(0xff);
    row.forEach((black, x) => {
      if (black) packed[x >> 3] = (packed[x >> 3] as number) & ~(0x80 >> (x & 7));
    });
    return packed;
  });
}

const u32be = (value: number) => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0);
  return out;
};

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** A zlib stream of stored (uncompressed) blocks: the same bytes on every zlib build. */
function storedZlib(data: Uint8Array): Uint8Array {
  const blocks: Uint8Array[] = [Uint8Array.of(0x78, 0x01)];
  for (let at = 0; at < data.byteLength || at === 0; at += 0xffff) {
    const part = data.subarray(at, at + 0xffff);
    const last = at + 0xffff >= data.byteLength ? 1 : 0;
    const len = part.byteLength;
    blocks.push(Uint8Array.of(last, len & 0xff, len >> 8, ~len & 0xff, (~len >> 8) & 0xff), part);
  }
  blocks.push(u32be(adler32(data)));
  return concat(blocks);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typed = concat([new TextEncoder().encode(type), data]);
  return concat([u32be(data.byteLength), typed, u32be(crc32(typed))]);
}

/** A 1-bit greyscale PNG of `bitmap`, filter type 0 on every row. */
export function encodePng(bitmap: Bitmap): Uint8Array {
  const header = concat([u32be(bitmap.width), u32be(bitmap.height), Uint8Array.of(1, 0, 0, 0, 0)]);
  const raw = concat(packedRows(bitmap).flatMap((row) => [Uint8Array.of(0), row]));
  return concat([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk("IHDR", header),
    pngChunk("IDAT", storedZlib(raw)),
    pngChunk("IEND", new Uint8Array()),
  ]);
}

/** TIFF tags written by `encodeTiff`, in the ascending order a directory needs. */
const TIFF_TAGS = {
  width: 256,
  length: 257,
  bitsPerSample: 258,
  compression: 259,
  photometric: 262,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
} as const;
const SHORT = 3;
const LONG = 4;

/**
 * A 1-bit, uncompressed, single-strip little-endian TIFF of `bitmap` (BlackIsZero), with one
 * image directory right after the header and the pixels after it.
 */
export function encodeTiff(bitmap: Bitmap): Uint8Array {
  const pixels = concat(packedRows(bitmap));
  const tagCount = Object.keys(TIFF_TAGS).length;
  const pixelsAt = 8 + 2 + tagCount * 12 + 4;
  const entries: [number, number, number][] = [
    [TIFF_TAGS.width, LONG, bitmap.width],
    [TIFF_TAGS.length, LONG, bitmap.height],
    [TIFF_TAGS.bitsPerSample, SHORT, 1],
    [TIFF_TAGS.compression, SHORT, 1],
    [TIFF_TAGS.photometric, SHORT, 1],
    [TIFF_TAGS.stripOffsets, LONG, pixelsAt],
    [TIFF_TAGS.samplesPerPixel, SHORT, 1],
    [TIFF_TAGS.rowsPerStrip, LONG, bitmap.height],
    [TIFF_TAGS.stripByteCounts, LONG, pixels.byteLength],
  ];
  const head = new Uint8Array(pixelsAt);
  const data = new DataView(head.buffer);
  head.set([0x49, 0x49, 42, 0]);
  data.setUint32(4, 8, true);
  data.setUint16(8, tagCount, true);
  entries.forEach(([tag, type, value], i) => {
    const at = 10 + i * 12;
    data.setUint16(at, tag, true);
    data.setUint16(at + 2, type, true);
    data.setUint32(at + 4, 1, true);
    if (type === SHORT) data.setUint16(at + 8, value, true);
    else data.setUint32(at + 8, value, true);
  });
  return concat([head, pixels]);
}
