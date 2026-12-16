import { dirname, join } from "node:path";
import { isCompiledEntryPath } from "@aa/core";

/**
 * The OCR worker script's module specifier, resolved at run time when running from source. Not a
 * path from `import.meta`: the bundler would compile the build machine's path into the binary.
 */
export const OCR_WORKER_SPECIFIER = "@aa/parse/ocr-worker";

/**
 * The OCR worker script's name next to the entry in the compiled binary: tools/build compiles
 * packages/parse/src/ocr/ocr-worker.ts as an extra entrypoint named `[name].[ext]`.
 */
export const OCR_WORKER_BUNDLED = "ocr-worker.js";

/**
 * The OCR worker script for the entry the runtime started (`Bun.main`): the copy embedded next to
 * it in the binary, or the source file, resolved from the entry at run time. `OcrThread` alone
 * calls this, with `Bun.main`, so no caller can choose the script a thread runs.
 */
export const ocrWorkerPath = (entryPath: string): string =>
  isCompiledEntryPath(entryPath)
    ? join(dirname(entryPath), OCR_WORKER_BUNDLED)
    : Bun.resolveSync(OCR_WORKER_SPECIFIER, dirname(entryPath));
