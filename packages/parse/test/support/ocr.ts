import { PARSE_LIMITS, type ParseLimits, type ParseOutput, type Result } from "@aa/core";
import { MEDIA } from "#src/media-types.ts";
import { createOcrEngine, type OcrEngine } from "#src/ocr/engine.ts";
import { parseFileBytes, parseLeaves } from "#src/registry.ts";

/** The OCR pack's language data as installed (a devDependency here; embedded by @aa/assets). */
const LANGUAGE_DATA = Bun.resolveSync(
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  import.meta.dir,
);

/** The OCR worker script in this package, for running from source. */
export const OCR_WORKER_SOURCE = Bun.resolveSync("#src/ocr/ocr-worker.ts", import.meta.dir);

export const readLanguageData = async (): Promise<Uint8Array> =>
  new Uint8Array(await Bun.file(LANGUAGE_DATA).arrayBuffer());

/** An OCR engine as the parse worker creates it, from source. Close it after the tests. */
export const testOcrEngine = async (): Promise<OcrEngine> =>
  createOcrEngine({ languageData: await readLanguageData(), workerPath: OCR_WORKER_SOURCE });

/** Parses bytes as the worker does with the OCR pack, with the real limits or tighter ones. */
export const parseWithOcr = (
  engine: OcrEngine,
  bytes: Uint8Array,
  declared: string = MEDIA.unknown,
  limits: Partial<ParseLimits> = {},
): Promise<Result<ParseOutput>> =>
  parseFileBytes(bytes, declared, parseLeaves(engine), { ...PARSE_LIMITS, ...limits });
