import { type AssetReader, bundledAssets, OCR_ASSETS } from "@aa/assets";
import { PARSE_LIMITS } from "@aa/core";
import {
  createOcrEngine,
  createParsers,
  type LeafParser,
  type OcrEngine,
  parseLeaves,
} from "@aa/parse";
import {
  createParserRegistry,
  failOnStrayRejection,
  isParseWorkerEnv,
  runParseWorker,
  watchStrayRejections,
} from "@aa/sandbox";
import type { Command } from "@commander-js/extra-typings";
import { ocrWorkerPath, PARSE_WORKER_COMMAND } from "#src/wiring.ts";

/**
 * The OCR pack: an engine over the embedded language data, whose worker thread starts only if an
 * image comes. Undefined when the build has no language data, and images are then recorded as
 * `needs_ocr`.
 */
function bundledOcr(assets: AssetReader): OcrEngine | undefined {
  const languageData = assets.readBytes(OCR_ASSETS.languageData);
  if (!languageData.ok) return undefined;
  return createOcrEngine({ languageData: languageData.value, workerPath: ocrWorkerPath() });
}

/**
 * The parse child's body, wired once for `aa __parse` (and for the tests' stand-in leaves; no
 * `leaves` means the built-in ones, with the OCR pack from `assets` when it holds one). The
 * sandbox's stray-rejection guard goes both to the leaves that read under it (PDF, images), so
 * such a rejection fails that file alone, and to the worker, which fails the whole job for one
 * seen outside every leaf's scope. The OCR thread is stopped once the job is answered.
 */
export async function runWiredParseWorker(
  leaves?: readonly LeafParser[],
  assets: AssetReader = bundledAssets,
): Promise<void> {
  const strayRejectionSeen = watchStrayRejections();
  const ocr = leaves === undefined ? bundledOcr(assets) : undefined;
  const parsers = createParsers(leaves ?? parseLeaves(ocr), PARSE_LIMITS, failOnStrayRejection);
  try {
    await runParseWorker(createParserRegistry(parsers), {
      stdin: Bun.stdin.stream(),
      writeStdout: (bytes) => Bun.write(Bun.stdout, bytes),
      strayRejectionSeen,
    });
  } finally {
    await ocr?.close();
  }
}

/**
 * `aa __parse`: the parse sandbox child. Hidden from help, and refused unless the sandbox started
 * it, so it never runs by accident in a terminal. It reads stdin and writes stdout only.
 */
export function registerParseWorker(program: Command): void {
  program
    .command(PARSE_WORKER_COMMAND, { hidden: true })
    .description("internal: parse one file from stdin inside the parse sandbox")
    .action(async () => {
      if (!isParseWorkerEnv(process.env)) {
        process.stderr.write(`aa: ${PARSE_WORKER_COMMAND} is internal to the parse sandbox\n`);
        process.exitCode = 1;
        return;
      }
      await runWiredParseWorker();
    });
}
