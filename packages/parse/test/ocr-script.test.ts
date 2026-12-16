import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOcrEngine, type OcrEngineOptions } from "#src/ocr/engine.ts";
import { OCR_WORKER_BUNDLED, ocrWorkerPath } from "#src/ocr/script.ts";
import { OcrThread } from "#src/ocr/thread.ts";
import { OCR_WORKER_SOURCE, readLanguageData } from "./support/ocr.ts";
import { drawText, encodePng } from "./support/text-image.ts";

/** A script that, if a thread ever ran it, would leave `marker` behind. */
let dir: string;
let probe: string;
let marker: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "aa-ocr-script-"));
  probe = join(dir, "probe.ts");
  marker = join(dir, "ran");
  await Bun.write(
    probe,
    `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "x");\n`,
  );
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the OCR thread's script", () => {
  test("is the source file from source, or the one compiled next to the binary's entry", () => {
    expect(ocrWorkerPath(Bun.resolveSync("./ocr.test.ts", import.meta.dir))).toBe(
      OCR_WORKER_SOURCE,
    );
    expect(ocrWorkerPath("/$bunfs/root/aa")).toBe(`/$bunfs/root/${OCR_WORKER_BUNDLED}`);
  });

  test("cannot be chosen by a caller of OcrThread", async () => {
    expect(OcrThread.length).toBe(0);
    const Unchecked = OcrThread as unknown as new (script: string) => OcrThread;
    const thread = new Unchecked(probe);
    try {
      // The real worker answers tesseract.js's `load` job; the probe would never answer.
      const loaded = await thread.call("load", { options: { lstmOnly: true, logging: false } });
      expect(loaded).toEqual({ loaded: true });
    } finally {
      await thread.stop();
    }
    expect(existsSync(marker)).toBe(false);
  }, 30_000);

  test("cannot be chosen by a caller of createOcrEngine", async () => {
    // @ts-expect-error The engine takes no worker script.
    const options: OcrEngineOptions = { languageData: await readLanguageData(), workerPath: probe };
    const engine = createOcrEngine(options);
    try {
      const result = await engine.recognize(encodePng(drawText(["ACCESS CONTROL"])), 30_000);
      expect(result.ok && result.value.flatMap((p) => p.lines)).toEqual(["ACCESS CONTROL"]);
    } finally {
      await engine.close();
    }
    expect(existsSync(marker)).toBe(false);
  }, 60_000);
});
