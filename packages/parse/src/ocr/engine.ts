import { err, ok, type Result } from "@aa/core";
import { PARSE_ERRORS } from "#src/errors.ts";
import { isRecord, OcrThread } from "#src/ocr/thread.ts";

/** One paragraph OCR found: its lines in reading order, and the engine's confidence (0 to 100). */
export interface OcrParagraph {
  readonly lines: readonly string[];
  readonly confidence: number;
}

/** OCR of single images, one at a time, in one worker thread started on first use. */
export interface OcrEngine {
  /**
   * The paragraphs in `image` (PNG, JPEG or TIFF bytes), in reading order. Over `timeoutMs`,
   * starting the thread included, the thread is stopped and the image breaks the image limit; any
   * other failure is an unreadable image. A later call starts a fresh thread.
   */
  recognize(image: Uint8Array, timeoutMs: number): Promise<Result<OcrParagraph[]>>;
  /** Stops the worker thread, if one runs, so the process can exit. */
  close(): Promise<void>;
}

export interface OcrEngineOptions {
  /** The gzip-compressed `eng.traineddata` (tessdata best_int), as embedded in the binary. */
  readonly languageData: Uint8Array;
  /** The worker script: `OCR_WORKER_SPECIFIER` resolved from source, its bundled copy in the binary. */
  readonly workerPath: string;
}

/**
 * The OCR worker script's module specifier, resolved at run time when running from source. Not a
 * path from `import.meta`: the bundler would compile the build machine's path into the binary.
 */
export const OCR_WORKER_SPECIFIER = "@aa/parse/ocr-worker";

const LANGUAGE = "eng";
/** Tesseract's `OEM.LSTM_ONLY`: the LSTM recogniser, the only one in the bundled data. */
const LSTM_ONLY = 1;

/**
 * Starts the thread's WASM core, hands it the language data in memory and initialises the
 * recogniser. The language goes to `loadLanguage` as data, so no path or URL is ever looked up,
 * and to `initialize` by its code (tesseract.js 7.0.0's own `createWorker` passes the data there
 * too, which fails).
 */
async function startThread(thread: OcrThread, languageData: Uint8Array): Promise<void> {
  await thread.call("load", { options: { lstmOnly: true, logging: false } });
  await thread.call("loadLanguage", {
    langs: [{ code: LANGUAGE, data: languageData }],
    options: { cacheMethod: "none", gzip: true, lstmOnly: true },
  });
  await thread.call("initialize", { langs: LANGUAGE, oem: LSTM_ONLY, config: {} });
}

/** Only the layout tree with its text: no hOCR, TSV, PDF or image copies. */
const OUTPUT = { text: false, blocks: true };

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

/** The engine's confidence as a number from 0 to 100; anything else (NaN included) is 0. */
const confidenceOf = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;

/** The paragraphs of a `recognize` result's `blocks`, with blank lines and paragraphs dropped. */
export function paragraphsOf(data: unknown): OcrParagraph[] {
  const blocks = isRecord(data) ? records(data.blocks) : [];
  return blocks
    .flatMap((block) => records(block.paragraphs))
    .map((paragraph) => ({
      lines: records(paragraph.lines)
        .map((line) => (typeof line.text === "string" ? line.text.trimEnd() : ""))
        .filter((text) => text.trim() !== ""),
      confidence: confidenceOf(paragraph.confidence),
    }))
    .filter((paragraph) => paragraph.lines.length > 0);
}

const TIMED_OUT = Symbol("timed out");

function deadline(ms: number): { readonly done: Promise<typeof TIMED_OUT>; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return { done, cancel: () => clearTimeout(timer) };
}

interface Running {
  readonly thread: OcrThread;
  readonly ready: Promise<void>;
}

export function createOcrEngine(options: OcrEngineOptions): OcrEngine {
  let running: Running | undefined;

  const launch = (): Running => {
    const thread = new OcrThread(options.workerPath);
    const ready = startThread(thread, options.languageData);
    // Awaited by every recognize; a thread stopped before anyone awaits it must not leave a stray.
    ready.catch(() => undefined);
    return { thread, ready };
  };

  const stop = async () => {
    const current = running;
    running = undefined;
    await current?.thread.stop();
  };

  return {
    async recognize(image, timeoutMs) {
      running ??= launch();
      const { thread, ready } = running;
      const job = ready
        .then(() => {
          // One copy of the image, moved to the thread rather than cloned again on the way.
          const copy = image.slice();
          return thread.call("recognize", { image: copy, options: {}, output: OUTPUT }, [
            copy.buffer,
          ]);
        })
        .then(paragraphsOf);
      const timer = deadline(timeoutMs);
      const outcome = await Promise.race([job, timer.done]).catch(() => undefined);
      timer.cancel();
      if (outcome === TIMED_OUT) {
        await stop();
        return err(PARSE_ERRORS.imageLimit);
      }
      if (outcome === undefined) {
        await stop();
        return err(PARSE_ERRORS.unreadable);
      }
      return ok(outcome);
    },
    close: stop,
  };
}
