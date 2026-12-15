import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createWorker, OEM } from "tesseract.js";
import { COMPILED, compiledWorkaround } from "#src/build-info.ts";
import { fromChecks, type SpikeItem } from "#src/result.ts";

/**
 * In a compiled binary tesseract.js cannot find its worker script on disk, so build.ts embeds it as
 * a second entrypoint named `index.js` next to the main one (in Bun's embedded file system).
 */
export const TESSERACT_WORKER_ENTRY = "node_modules/tesseract.js/src/worker-script/node/index.js";

function workerPath(): { workerPath?: string } {
  return COMPILED ? { workerPath: join(dirname(Bun.main), "index.js") } : {};
}

/**
 * "Must never download (verify offline start)": start the worker and its WASM core with no
 * language and a local, empty language folder, so no code path that downloads is reached. The
 * `eng` data itself is not in the approved dependency list, so OCR output is not checked here.
 */
export const tesseractItem: SpikeItem = {
  name: "tesseract-offline-start",
  async run() {
    const langPath = mkdtempSync(join(tmpdir(), "aa-spike-lang-"));
    const statuses: string[] = [];
    try {
      const worker = await createWorker([], OEM.LSTM_ONLY, {
        ...workerPath(),
        langPath,
        cacheMethod: "none",
        gzip: false,
        logger: (m) => statuses.push(m.status),
      });
      await worker.terminate();
      const outcome = fromChecks(
        {
          "WASM core loaded": statuses.includes("loading tesseract core"),
          "API initialised": statuses.includes("initializing api"),
        },
        "worker and WASM core started with no language and a local langPath; eng data not bundled, OCR not run",
      );
      return compiledWorkaround(
        outcome,
        "worker script as a second entrypoint (workerPath) and the inlined .wasm.js core builds",
      );
    } finally {
      rmSync(langPath, { recursive: true, force: true });
    }
  },
};
