/**
 * A worker thread started by ocr.test.ts: loads the OCR worker's preamble as ocr-worker.ts does,
 * then posts how the network APIs answer inside the thread.
 */
import "#src/ocr/offline.ts";
import { parentPort } from "node:worker_threads";
import { probeNetwork } from "@aa/core/testing";

parentPort?.postMessage(probeNetwork());
