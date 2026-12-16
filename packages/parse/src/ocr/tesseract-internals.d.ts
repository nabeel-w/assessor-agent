/**
 * Types for the two tesseract.js 7.0.0 worker modules the OCR worker thread loads directly
 * (ocr-worker.ts). They are untyped CommonJS; only what the worker uses is declared.
 */
declare module "tesseract.js/src/worker-script/index.js" {
  /** The worker's I/O: where it gets its WASM core, and how it would fetch, cache and unzip. */
  export interface TesseractAdapter {
    getCore: (lstmOnly: boolean, corePath: unknown, res: unknown) => Promise<unknown>;
    gunzip: (data: Uint8Array) => Uint8Array;
    fetch: (url: string) => Promise<never>;
    readCache: (path: string) => Promise<never>;
    writeCache: (path: string, data: Uint8Array) => Promise<never>;
    deleteCache: (path: string) => Promise<never>;
    checkCache: (path: string) => Promise<boolean>;
  }
  export function setAdapter(adapter: TesseractAdapter): void;
  export function dispatchHandlers(packet: unknown, send: (reply: unknown) => void): void;
}

declare module "tesseract.js/src/worker-script/node/getCore.js" {
  const getCore: (lstmOnly: boolean, corePath: unknown, res: unknown) => Promise<unknown>;
  export default getCore;
}
