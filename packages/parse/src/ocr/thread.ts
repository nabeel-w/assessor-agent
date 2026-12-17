import { Worker } from "node:worker_threads";
import { ocrWorkerPath } from "#src/ocr/script.ts";

/** The jobs of tesseract.js 7.0.0's worker protocol that the OCR engine sends. */
export type OcrAction = "load" | "loadLanguage" | "initialize" | "recognize";

interface Pending {
  readonly resolve: (data: unknown) => void;
  readonly reject: (reason: Error) => void;
}

const WORKER_ID = "aa-ocr";

/** What ocr-worker.ts's adapter refuses every download and file read with. */
export const OCR_ADAPTER_REFUSAL = "refused: OCR reads nothing but its job";
/** True for an object the worker protocol's messages and results can be read from. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * One OCR worker thread (ocr-worker.ts), spoken to in tesseract.js's own message protocol: each
 * job is `{workerId, jobId, action, payload}`, and the thread answers with the same ids and a
 * status of `progress`, `resolve` or `reject`. Driving the thread directly, rather than through
 * tesseract.js's `createWorker`, keeps the thread in reach the whole time, so a job that runs
 * over can always be stopped, and leaves no tesseract.js code that can fetch in this thread.
 * Once the thread fails or exits, every job still waiting and every later one is rejected. A job
 * the thread rejects carries the thread's reason as `cause`, in memory only (the engine maps any
 * failure to a fixed error). The thread always runs ocr-worker.ts, found from this module's own
 * `import.meta.dir` (`ocrWorkerPath`); the constructor takes no script, so no caller can start a
 * thread on another.
 */
export class OcrThread {
  readonly #worker: Worker;
  readonly #pending = new Map<string, Pending>();
  #nextJob = 0;
  #stopped = false;

  constructor() {
    this.#worker = new Worker(ocrWorkerPath(import.meta.dir));
    this.#worker.on("message", (reply: unknown) => this.#settle(reply));
    this.#worker.on("error", () => this.#fail());
    this.#worker.on("exit", () => this.#fail());
  }

  /**
   * Sends one job and resolves to the data the thread resolves it with. Buffers in `transfer`
   * move to the thread rather than being copied, and are unusable here afterwards.
   */
  call(action: OcrAction, payload: unknown, transfer: ArrayBuffer[] = []): Promise<unknown> {
    if (this.#stopped) return Promise.reject(new Error("OCR thread stopped"));
    const jobId = `${action}-${this.#nextJob++}`;
    return new Promise((resolve, reject) => {
      this.#pending.set(jobId, { resolve, reject });
      this.#worker.postMessage({ workerId: WORKER_ID, jobId, action, payload }, transfer);
    });
  }

  /** Stops the thread at once, whatever it is doing. */
  async stop(): Promise<void> {
    this.#fail();
    await this.#worker.terminate();
  }

  #settle(reply: unknown): void {
    if (!isRecord(reply) || typeof reply.jobId !== "string") return;
    const pending = this.#pending.get(reply.jobId);
    if (pending === undefined || reply.status === "progress") return;
    this.#pending.delete(reply.jobId);
    if (reply.status === "resolve") pending.resolve(reply.data);
    else pending.reject(new Error("OCR job rejected", { cause: reply.data }));
  }

  #fail(): void {
    this.#stopped = true;
    for (const pending of this.#pending.values()) pending.reject(new Error("OCR thread stopped"));
    this.#pending.clear();
  }
}
