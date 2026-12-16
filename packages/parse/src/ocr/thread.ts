import { Worker } from "node:worker_threads";

/** The jobs of tesseract.js 7.0.0's worker protocol that the OCR engine sends. */
export type OcrAction = "load" | "loadLanguage" | "initialize" | "recognize";

interface Pending {
  readonly resolve: (data: unknown) => void;
  readonly reject: (reason: Error) => void;
}

const WORKER_ID = "aa-ocr";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * One OCR worker thread (ocr-worker.ts), spoken to in tesseract.js's own message protocol: each
 * job is `{workerId, jobId, action, payload}`, and the thread answers with the same ids and a
 * status of `progress`, `resolve` or `reject`. Driving the thread directly, rather than through
 * tesseract.js's `createWorker`, keeps the thread in reach the whole time, so a job that runs
 * over can always be stopped, and leaves no tesseract.js code that can fetch in this thread.
 * Once the thread fails or exits, every job still waiting and every later one is rejected.
 */
export class OcrThread {
  readonly #worker: Worker;
  readonly #pending = new Map<string, Pending>();
  #nextJob = 0;
  #stopped = false;

  constructor(workerPath: string) {
    this.#worker = new Worker(workerPath);
    this.#worker.on("message", (reply: unknown) => this.#settle(reply));
    this.#worker.on("error", () => this.#fail());
    this.#worker.on("exit", () => this.#fail());
  }

  /** Sends one job and resolves to the data the thread resolves it with. */
  call(action: OcrAction, payload: unknown): Promise<unknown> {
    if (this.#stopped) return Promise.reject(new Error("OCR thread stopped"));
    const jobId = `${action}-${this.#nextJob++}`;
    return new Promise((resolve, reject) => {
      this.#pending.set(jobId, { resolve, reject });
      this.#worker.postMessage({ workerId: WORKER_ID, jobId, action, payload });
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
    else pending.reject(new Error("OCR job rejected"));
  }

  #fail(): void {
    this.#stopped = true;
    for (const pending of this.#pending.values()) pending.reject(new Error("OCR thread stopped"));
    this.#pending.clear();
  }
}
