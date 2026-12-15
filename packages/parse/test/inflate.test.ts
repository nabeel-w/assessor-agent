import { describe, expect, spyOn, test } from "bun:test";
import { deflateSync, Inflate } from "fflate";
import { DEFLATED, inflateExactly, measureInflated, STORED } from "#src/zip/inflate.ts";

const data = new Uint8Array(3_000_000).fill(0x61);
const compressed = deflateSync(data);

describe("inflateExactly", () => {
  test("returns the data when it inflates to exactly the declared size", () => {
    expect(inflateExactly(compressed, DEFLATED, data.byteLength)).toEqual(data);
    expect(inflateExactly(data, STORED, data.byteLength)).toBe(data);
  });

  test("stops at the declared size instead of inflating what is left", () => {
    // Pseudo-random bytes (xorshift) barely compress, so the input takes many steps to push.
    let state = 0x2545f491;
    const noise = Uint8Array.from({ length: 1_000_000 }, () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state & 0xff;
    });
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

  test("measures an entry without keeping it, with the same verdicts", () => {
    expect(measureInflated(compressed, DEFLATED, data.byteLength)).toBeUndefined();
    expect(measureInflated(compressed, DEFLATED, data.byteLength - 1)).toBe("over");
    expect(measureInflated(compressed, DEFLATED, data.byteLength + 1)).toBe("corrupt");
    expect(measureInflated(data, STORED, data.byteLength)).toBeUndefined();
  });
});
