import { describe, expect, test } from "bun:test";
import { MB, MiB, PARSE_LIMITS } from "@aa/core";
import { deflateSync } from "fflate";
import { MEDIA } from "#src/media-types.ts";
import { errorCode, expectOk, parseBytes } from "./support/parse.ts";
import { buildZip, nestZip, overlappingZip } from "./support/zip-builder.ts";

const GRACE = PARSE_LIMITS.ratioGraceBytes;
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

  test("lets a small, repetitive file through on the file's one grace", async () => {
    const zip = buildZip([{ name: "blank.txt", data: " ".repeat(GRACE / 2) }]);
    expect(expectOk(await parseBytes(zip)).entries?.[0]?.status).toBe("parsed");
  });

  test("the grace is one pool for the whole file, not one for each entry", async () => {
    const entries = Array.from({ length: 2 }, (_, i) => ({
      name: `part-${i}.txt`,
      data: " ".repeat(GRACE * 0.6),
    }));
    expect(errorCode(await parseBytes(buildZip(entries)))).toBe(LIMIT);
    expect(errorCode(await parseBytes(buildZip(entries.slice(1))))).toBe("ok");
  });

  test("the grace does not stack across nested archives: 1,800 nested 1 MiB bombs", async () => {
    // The review's fan-out: 30 stored zips of 60 stored zips, each holding 1 MiB of zeros in
    // about 1 KB. With a grace for each entry and archive it inflated 1.89 GB from 2.2 MB.
    const bomb = buildZip([{ name: "z.bin", data: zeros(MiB - 64) }]);
    const middle = buildZip(
      Array.from({ length: 60 }, (_, i) => ({ name: `${i}.zip`, data: bomb, method: 0 as const })),
    );
    const top = buildZip(
      Array.from({ length: 30 }, (_, i) => ({
        name: `${i}.zip`,
        data: middle,
        method: 0 as const,
      })),
    );
    expect(top.byteLength).toBeLessThan(2.5 * MB);
    expect(errorCode(await parseBytes(top))).toBe(LIMIT);
  });

  test("holds the whole file to the ratio across nesting, though each entry is within it", async () => {
    const text = Array.from({ length: 4_000 }, (_, i) => `row ${i} ok`).join("\n");
    const inner = buildZip([{ name: "rows.txt", data: text }]);
    const ratio = Math.ceil(text.length / deflateSync(new TextEncoder().encode(text)).byteLength);
    const limits = { maxCompressionRatio: ratio, ratioGraceBytes: 0 };
    expect(errorCode(await parseBytes(inner, MEDIA.zip, limits))).toBe("ok");
    const outer = buildZip([{ name: "inner.zip", data: inner, method: 0 }]);
    expect(errorCode(await parseBytes(outer, MEDIA.zip, limits))).toBe(LIMIT);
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
