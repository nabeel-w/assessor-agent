import { describe, expect, test } from "bun:test";
import { createAssetReader } from "@aa/assets";
import type { AaErrorCode } from "@aa/core";
import { loadSnapshot } from "#src/index.ts";
import { fixtureTable, fixtureTexts, memoryAssets, repinned, testDigest } from "./support.ts";

const V = "2000.01";
const CATALOG = `ism/${V}/ISM_catalog.json`;
const PROTECTED = `ism/${V}/ISM_PROTECTED-baseline_profile.json`;
const MANIFEST = `ism/${V}/snapshot.json`;

const codeOf = (files: Readonly<Record<string, string>>): AaErrorCode | "ok" => {
  const result = loadSnapshot({ assets: memoryAssets(files), digest: testDigest }, V);
  return result.ok ? "ok" : result.error.code;
};

/** The fixture pinned to `testDigest`, then `key` changed after the pins were taken. */
function changedAfterPinning(key: string, change: (text: string) => string) {
  const files = repinned(fixtureTexts(V));
  files[key] = change(files[key] ?? "");
  return codeOf(files);
}

describe("each bundled ISM file is checked against its pinned SHA-256 before it is parsed (FR-2)", () => {
  test("files that match their pins load", () => {
    expect(codeOf(repinned(fixtureTexts(V)))).toBe("ok");
  });

  test("a catalogue changed after pinning is refused as tampering", () => {
    expect(changedAfterPinning(CATALOG, (t) => t.replace('"value": "5"', '"value": "6"'))).toBe(
      "SECURITY_TAMPER_DETECTED",
    );
  });

  test("a baseline profile changed after pinning is refused as tampering", () => {
    expect(changedAfterPinning(PROTECTED, (t) => `${t} `)).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a changed pin in the manifest is refused as tampering", () => {
    const changed = changedAfterPinning(MANIFEST, (t) => {
      const manifest = JSON.parse(t);
      manifest.catalog.sha256 = "0".repeat(64);
      return JSON.stringify(manifest);
    });
    expect(changed).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a mismatch is found before parsing: a file that is not even JSON is tampering", () => {
    expect(changedAfterPinning(CATALOG, (t) => t.slice(0, 100))).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("the fixtures pin real SHA-256s, which the test stand-in digest never matches", () => {
    const result = loadSnapshot(
      { assets: createAssetReader(fixtureTable(V)), digest: testDigest },
      V,
    );
    expect(result.ok ? "ok" : result.error.code).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a file that is not UTF-8 is malformed, once its hash matches", () => {
    const files = fixtureTexts(V);
    const bytes = new Uint8Array([0xff, 0xfe, 0x00]);
    const assets = memoryAssets(repinned(files));
    const reader = {
      ...assets,
      readBytes: (key: string) =>
        key === CATALOG ? { ok: true as const, value: bytes } : assets.readBytes(key),
    };
    const pinned = JSON.parse(repinned(files)[MANIFEST] ?? "");
    pinned.catalog.sha256 = testDigest.sha256(bytes);
    const withPin = {
      ...reader,
      read: (key: string) =>
        key === MANIFEST ? { ok: true as const, value: JSON.stringify(pinned) } : assets.read(key),
    };
    const result = loadSnapshot({ assets: withPin, digest: testDigest }, V);
    expect(result.ok ? "ok" : result.error.code).toBe("INTERNAL_PARSE_FAILED");
  });

  test("a catalogue whose OSCAL metadata names another release is malformed", () => {
    const files = fixtureTexts(V);
    files[CATALOG] = (files[CATALOG] ?? "").replace('"version": "2000.01"', '"version": "2000.06"');
    expect(codeOf(repinned(files))).toBe("INTERNAL_PARSE_FAILED");
  });
});
