/**
 * Test support other workspaces may use (`@aa/parse/testing`): the committed fixtures, the golden
 * fixtures and the fuzzing arbitraries, so the sandbox tests in apps/cli read and fuzz the same
 * inputs. Never imported by product code (the deps check refuses it), so none of it reaches the
 * binary.
 */

export { LEAF_PARSERS } from "#src/registry.ts";
export {
  FIXTURES,
  GOLDEN,
  type Golden,
  goldenPath,
  OCR_GOLDEN,
  PDF_UNAWAITED_PREFETCH,
  readFixture,
} from "./fixtures.ts";
export { fuzzInputs } from "./mutate.ts";
export { OCR_WORKER_SOURCE } from "./ocr.ts";
export { drawText, encodePng, encodeTiff } from "./text-image.ts";
export { buildZip } from "./zip-builder.ts";
