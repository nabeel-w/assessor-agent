/**
 * The OCR worker thread: tesseract.js 7.0.0's own worker body with an adapter of ours, so the
 * thread can read nothing but the messages it is sent. Language data arrives in memory with the
 * job (`ocr/engine.ts`); every way tesseract.js has to download or cache it, `fetch` and its
 * file cache, is replaced with a refusal, so no code path in the thread reaches the network or
 * the disk; and the runtime's own network APIs are refused before anything else loads
 * (`ocr/offline.ts`), should a later tesseract.js grow another path. `getCore` is tesseract.js's own: it loads the WASM core that suits the CPU (in the
 * compiled binary, a build with the WASM inlined; see tools/build). Its console is silenced, so
 * nothing it prints can reach the parse child's stdout, which carries the sandbox's reply.
 *
 * Started by `createOcrEngine` from its source path, or in the binary as the extra entrypoint
 * `ocr-worker.js` (tools/build).
 */
// First, so the thread has no network before any of tesseract.js loads.
import "#src/ocr/offline.ts";
import { parentPort } from "node:worker_threads";
import { gunzipSync } from "node:zlib";
import { dispatchHandlers, setAdapter } from "tesseract.js/src/worker-script/index.js";
import getCore from "tesseract.js/src/worker-script/node/getCore.js";
import { OCR_ADAPTER_REFUSAL } from "#src/ocr/thread.ts";

const refuse = () => Promise.reject(new Error(OCR_ADAPTER_REFUSAL));
const silent = () => undefined;

for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
  console[method] = silent;
}

setAdapter({
  getCore,
  gunzip: gunzipSync,
  fetch: refuse,
  readCache: refuse,
  writeCache: refuse,
  deleteCache: refuse,
  checkCache: () => Promise.resolve(false),
});

parentPort?.on("message", (packet: unknown) =>
  dispatchHandlers(packet, (reply) => parentPort?.postMessage(reply)),
);
