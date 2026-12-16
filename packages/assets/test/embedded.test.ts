import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";
import { EMBEDDED_FILES } from "#src/embedded.ts";
import { bundledAssets, OCR_ASSETS } from "#src/index.ts";

const ISM_DIR = join(import.meta.dir, "..", "src", "ism");

/** Every file under src/ism/, as its asset key. */
function filesOnDisk(): string[] {
  if (!existsSync(ISM_DIR)) return [];
  return readdirSync(ISM_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(ISM_DIR.length + 1))
    .map((path) => `ism/${path.split(sep).join("/")}`)
    .sort();
}

describe("embedded files", () => {
  test("every file under src/ism/ is embedded under its key, and nothing else is", () => {
    const embeddedIsm = Object.keys(EMBEDDED_FILES).filter((key) => key.startsWith("ism/"));
    expect(embeddedIsm.sort()).toEqual(filesOnDisk());
  });

  test("every embedded file can be read", () => {
    for (const key of bundledAssets.list("")) {
      expect(bundledAssets.readBytes(key).ok).toBe(true);
    }
  });

  test("the OCR pack is embedded: gzip-compressed language data and a PNG self-test image", () => {
    const data = bundledAssets.readBytes(OCR_ASSETS.languageData);
    expect(data.ok && [...data.value.subarray(0, 2)]).toEqual([0x1f, 0x8b]);
    const image = bundledAssets.readBytes(OCR_ASSETS.selfTestImage);
    expect(image.ok && [...image.value.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });
});
