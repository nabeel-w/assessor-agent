/**
 * Imported first by the OCR worker thread (ocr-worker.ts), so the network is gone before any of
 * tesseract.js loads: a thread starts with its own globals, so the parse child's refusal does not
 * reach it.
 */
import { refuseNetwork } from "@aa/core";

refuseNetwork();
