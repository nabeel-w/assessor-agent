import { join } from "node:path";
import { isCompiledEntryPath } from "@aa/core";

/**
 * The OCR worker script's name next to the entry in the compiled binary: tools/build compiles
 * packages/parse/src/ocr/ocr-worker.ts as an extra entrypoint named `[name].[ext]`.
 */
export const OCR_WORKER_BUNDLED = "ocr-worker.js";

/**
 * The OCR worker script for the thread module in `moduleDir`: the copy compiled next to the entry
 * in the binary, where tools/build inlines `import.meta.dir` as the embedded root (`/$bunfs/root`,
 * `B:\~BUN\root`), or ocr-worker.ts beside it from source. `OcrThread` alone calls this, with its
 * own `import.meta.dir`, which no other module can change (unlike `Bun.main` or
 * `Bun.resolveSync`, both writable), so no caller can choose the script a thread runs.
 */
export const ocrWorkerPath = (moduleDir: string): string =>
  join(moduleDir, isCompiledEntryPath(`${moduleDir}/`) ? OCR_WORKER_BUNDLED : "ocr-worker.ts");
