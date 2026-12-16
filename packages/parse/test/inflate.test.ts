import { describe, expect, spyOn, test } from "bun:test";
import { deflateSync, Inflate } from "fflate";
import { DEFLATED, inflateExactly, measureInflated, STORED } from "#src/zip/inflate.ts";

const data = new Uint8Array(3_000_000).fill(0x61);
const compressed = deflateSync(data);

/** Pseudo-random bytes (xorshift). */
function noiseOf(length: number): Uint8Array {
  let state = 0x2545f491;
  return Uint8Array.from({ length }, () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state & 0xff;
  });
}

describe("inflateExactly", () => {
  test("returns the data when it inflates to exactly the declared size", () => {
    expect(inflateExactly(compressed, DEFLATED, data.byteLength)).toEqual(data);
    expect(inflateExactly(data, STORED, data.byteLength)).toBe(data);
  });

  test("stops at the declared size instead of inflating what is left", () => {
    // Pseudo-random bytes barely compress, so the input takes many steps to push.
    const noise = noiseOf(1_000_000);
    const input = deflateSync(noise);
    const push = spyOn(Inflate.prototype, "push");
    try {
      expect(inflateExactly(input, DEFLATED, 1_000)).toBe("over");
      expect(push.mock.calls.length).toBeLessThanOrEqual(2);
      expect(measureInflated(input, DEFLATED, 1_000)).toBe("over");
      expect(push.mock.calls.length).toBeLessThanOrEqual(4);
      expect(inflateExactly(input, DEFLATED, noise.byteLength)).toEqual(noise);
      expect(push.mock.calls.length).toBeGreaterThan(50);
    } finally {
      push.mockRestore();
    }
  });

  test("refuses data that ends short of the declared size, or is corrupt", () => {
    expect(inflateExactly(compressed, DEFLATED, data.byteLength + 1)).toBe("corrupt");
    expect(inflateExactly(compressed.subarray(0, 10), DEFLATED, data.byteLength)).toBe("corrupt");
    expect(inflateExactly(Uint8Array.from([0xff, 0xff, 0xff]), DEFLATED, 3)).toBe("corrupt");
    expect(inflateExactly(data, STORED, data.byteLength - 1)).toBe("over");
    expect(inflateExactly(data, STORED, data.byteLength + 1)).toBe("corrupt");
  });

  test("refuses bytes left after the end of the deflate stream, whatever they hold", () => {
    const small = deflateSync(new TextEncoder().encode("hello world"));
    const tails = [
      [0],
      [0x50, 0x4b, 0x03, 0x04],
      Array.from(compressed),
      new Array(20_000).fill(0),
    ];
    for (const tail of tails) {
      const padded = Uint8Array.from([...small, ...tail]);
      expect(inflateExactly(padded, DEFLATED, 11)).toBe("corrupt");
      expect(measureInflated(padded, DEFLATED, 11)).toBe("corrupt");
    }
    expect(measureInflated(small, DEFLATED, 11)).toBeUndefined();
    // A stream longer than one 16 KiB input step, then one byte more.
    const steps = deflateSync(noiseOf(16 * 1024 * 2), { level: 0 });
    expect(measureInflated(steps, DEFLATED, 32 * 1024)).toBeUndefined();
    const over = Uint8Array.from([...steps, 0]);
    expect(measureInflated(over, DEFLATED, 32 * 1024)).toBe("corrupt");
  });

  test("stops pushing once the stream has ended, however many bytes follow it", () => {
    // fflate keeps appending pushes after the end: 20 MB of tail once took about 7 s.
    const small = deflateSync(new TextEncoder().encode("hello world"));
    const padded = new Uint8Array(small.byteLength + 20_000_000);
    padded.set(small);
    const push = spyOn(Inflate.prototype, "push");
    try {
      const started = performance.now();
      expect(measureInflated(padded, DEFLATED, 11)).toBe("corrupt");
      expect(inflateExactly(padded, DEFLATED, 11)).toBe("corrupt");
      expect(performance.now() - started).toBeLessThan(1_000);
      expect(push.mock.calls.length).toBe(2);
    } finally {
      push.mockRestore();
    }
  });

  test("measures an entry without keeping it, with the same verdicts", () => {
    expect(measureInflated(compressed, DEFLATED, data.byteLength)).toBeUndefined();
    expect(measureInflated(compressed, DEFLATED, data.byteLength - 1)).toBe("over");
    expect(measureInflated(compressed, DEFLATED, data.byteLength + 1)).toBe("corrupt");
    expect(measureInflated(data, STORED, data.byteLength)).toBeUndefined();
  });
});
