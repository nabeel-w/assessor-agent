import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { decodeFrames, encodeFrame, framePrefix, MAX_FRAME_BYTES } from "#src/framing.ts";
import {
  decodeRequest,
  decodeResponse,
  encodeRequest,
  encodeResponse,
  failureResponse,
  successResponse,
  WorkerFailure,
} from "#src/protocol.ts";

const bytesOf = async (parts: readonly Uint8Array[]) =>
  new Uint8Array(await new Blob([...parts]).arrayBuffer());

describe("framing", () => {
  test("round-trips any sequence of frames", () => {
    fc.assert(
      fc.property(fc.array(fc.uint8Array({ maxLength: 512 }), { maxLength: 8 }), (payloads) => {
        const joined = new Uint8Array(payloads.flatMap((p) => [...encodeFrame(p)]));
        const frames = decodeFrames(joined, payloads.length);
        expect(frames?.map((f) => [...f])).toEqual(payloads.map((p) => [...p]));
      }),
    );
  });

  test("never throws on arbitrary bytes and rejects leftovers", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 256 }), fc.integer({ min: 0, max: 3 }), (b, n) => {
        const frames = decodeFrames(b, n);
        if (frames !== undefined) {
          expect(frames.reduce((sum, f) => sum + 4 + f.byteLength, 0)).toBe(b.byteLength);
        }
      }),
    );
  });

  test("rejects a cut-short frame and lengths out of range", () => {
    expect(decodeFrames(new Uint8Array([...framePrefix(5), 1, 2]), 1)).toBeUndefined();
    expect(decodeFrames(new Uint8Array([0, 0]), 1)).toBeUndefined();
    expect(() => framePrefix(-1)).toThrow(RangeError);
    expect(() => framePrefix(MAX_FRAME_BYTES + 1)).toThrow(RangeError);
  });
});

describe("request", () => {
  test("round-trips media type and bytes", async () => {
    const bytes = new Uint8Array([0, 1, 2, 255]);
    const job = decodeRequest(await bytesOf(encodeRequest({ mediaType: "text/plain", bytes })));
    expect(job?.mediaType).toBe("text/plain");
    expect([...(job?.bytes ?? [])]).toEqual([...bytes]);
  });

  test("rejects a size that does not match, a bad media type and extra keys", async () => {
    const frame = (header: unknown, body: Uint8Array) =>
      new Uint8Array([
        ...encodeFrame(new TextEncoder().encode(JSON.stringify(header))),
        ...encodeFrame(body),
      ]);
    const body = new Uint8Array(3);
    expect(
      decodeRequest(frame({ v: 1, mediaType: "text/plain", sizeBytes: 3 }, body)),
    ).toBeDefined();
    expect(
      decodeRequest(frame({ v: 1, mediaType: "text/plain", sizeBytes: 4 }, body)),
    ).toBeUndefined();
    expect(
      decodeRequest(frame({ v: 1, mediaType: "Not A Type", sizeBytes: 3 }, body)),
    ).toBeUndefined();
    expect(
      decodeRequest(frame({ v: 1, mediaType: "text/plain", sizeBytes: 3, path: "/x" }, body)),
    ).toBeUndefined();
  });

  test("takes a header frame of 4,096 bytes and refuses one of 4,097", () => {
    const json = JSON.stringify({ v: 1, mediaType: "text/plain", sizeBytes: 1 });
    const request = (headerBytes: number) =>
      new Uint8Array([
        ...encodeFrame(new TextEncoder().encode(json.padEnd(headerBytes, " "))),
        ...encodeFrame(new Uint8Array([7])),
      ]);
    expect(decodeRequest(request(4_096))?.bytes).toEqual(new Uint8Array([7]));
    expect(decodeRequest(request(4_097))).toBeUndefined();
  });
});

describe("response", () => {
  test("round-trips success and every failure code", () => {
    const success = successResponse({ mediaType: "text/plain", segments: [{ text: "a" }] });
    expect(decodeResponse(Buffer.concat(encodeResponse(success)))).toEqual(success);
    for (const failure of WorkerFailure.options) {
      expect(decodeResponse(Buffer.concat(encodeResponse(failureResponse(failure))))).toEqual(
        failureResponse(failure),
      );
    }
  });

  test("never throws on arbitrary bytes or arbitrary JSON", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 512 }), (b) => {
        decodeResponse(b);
        decodeResponse(encodeFrame(b));
      }),
    );
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const decoded = decodeResponse(
          encodeFrame(new TextEncoder().encode(JSON.stringify(value))),
        );
        if (decoded !== undefined) expect(decoded.v).toBe(1);
      }),
    );
  });
});
