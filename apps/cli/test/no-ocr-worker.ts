/**
 * `aa __parse` exactly as wired (`runWiredParseWorker`) with the built-in leaves, from a build
 * whose assets hold no OCR pack. The sandbox tests start it in place of the CLI to see images
 * recorded as needing OCR.
 */
import { createAssetReader } from "@aa/assets";
import { runWiredParseWorker } from "#src/commands/parse-worker.ts";

await runWiredParseWorker(undefined, createAssetReader({}));
