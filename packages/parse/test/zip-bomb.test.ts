import { describe, expect, test } from "bun:test";
import { PARSE_LIMITS } from "@aa/core";
import { MEDIA } from "#src/media-types.ts";
import { RATIO_GRACE_BYTES } from "#src/zip/zip-parser.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { buildZip, nestZip, overlappingZip } from "./support/zip-builder.ts";

const MB = 1_000_000;
const zeros = (bytes: number) => new Uint8Array(bytes);
const LIMIT = "SECURITY_LIMIT_EXCEEDED";

describe("zip bombs: compression ratio", () => {
  test("refuses an honest high-ratio entry before inflating it", async () => {
    const bomb = buildZip([{ name: "zeros.txt", data: zeros(40 * MB) }]);
    expect(bomb.byteLength).toBeLessThan(100_000);
    expect(errorCode(await parseBytes(bomb))).toBe(LIMIT);
  });

  test("stops at the declared size when the header lies, and records the entry as failed", async () => {
    const lying = buildZip([{ name: "zeros.txt", data: zeros(40 * MB), declaredSize: 1_000 }]);
    const entries = expectOk(await parseBytes(lying)).entries;
    expect(entries?.map((e) => [e.path[0], e.status])).toEqual([["zeros.txt", "failed"]]);
  });

  test("lets a small, repetitive file through below the grace size", async () => {
    const zip = buildZip([{ name: "blank.txt", data: " ".repeat(RATIO_GRACE_BYTES / 2) }]);
    expect(expectOk(await parseBytes(zip)).entries?.[0]?.status).toBe("parsed");
  });

  test("holds the whole archive to the ratio as well as each entry", async () => {
    const entries = Array.from({ length: 4 }, (_, i) => ({
      name: `part-${i}.txt`,
      data: " ".repeat(RATIO_GRACE_BYTES - 1),
    }));
    expect(errorCode(await parseBytes(buildZip(entries)))).toBe(LIMIT);
  });

  test("refuses entries that share their compressed data", async () => {
    expect(errorCode(await parseBytes(overlappingZip(zeros(500_000), 50)))).toBe(LIMIT);
  });
});

describe("zip bombs: entry count and total size", () => {
  test("refuses more entries than the limit before reading any", async () => {
    const many = buildZip(
      Array.from({ length: PARSE_LIMITS.maxEntries + 1 }, (_, i) => ({
        name: `${i}.txt`,
        method: 0 as const,
      })),
    );
    expect(errorCode(await parseBytes(many))).toBe(LIMIT);
  });

  test("counts entries across every nested archive together", async () => {
    const inner = buildZip(Array.from({ length: 3 }, (_, i) => ({ name: `${i}.txt`, data: "x" })));
    const outer = buildZip([
      { name: "a.zip", data: inner },
      { name: "b.zip", data: inner },
    ]);
    expect(errorCode(await parseBytes(outer, MEDIA.zip, { maxEntries: 8 }))).toBe("ok");
    expect(errorCode(await parseBytes(outer, MEDIA.zip, { maxEntries: 7 }))).toBe(LIMIT);
  });

  test("counts uncompressed bytes across every nested archive together", async () => {
    const inner = buildZip([{ name: "a.txt", data: "x".repeat(400) }]);
    const outer = buildZip([
      { name: "a.zip", data: inner, method: 0 },
      { name: "b.zip", data: inner, method: 0 },
    ]);
    const total = 2 * (inner.byteLength + 400);
    expect(
      errorCode(await parseBytes(outer, MEDIA.zip, { maxTotalUncompressedBytes: total })),
    ).toBe("ok");
    expect(
      errorCode(await parseBytes(outer, MEDIA.zip, { maxTotalUncompressedBytes: total - 1 })),
    ).toBe(LIMIT);
  });

  test("holds each entry to the per-file size limit", async () => {
    const zip = buildZip([{ name: "a.txt", data: "x".repeat(1_001), method: 0 }]);
    expect(errorCode(await parseBytes(zip, MEDIA.zip, { maxFileBytes: 1_000 }))).toBe(LIMIT);
  });

  test("a recursive bomb ends at the nesting limit, not at the bottom", async () => {
    const recursive = nestZip(buildZip([{ name: "zeros.txt", data: zeros(10 * MB) }]), "r.zip", 6);
    expect(errorCode(await parseBytes(recursive))).toBe(LIMIT);
  });
});
