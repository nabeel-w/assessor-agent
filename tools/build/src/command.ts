import { join } from "node:path";
import { inlineTesseractWasm } from "#src/plugins.ts";
import { type BuildTarget, binaryName } from "#src/targets.ts";

/** CLI entry point compiled into the binary, relative to the repo root. */
export const ENTRY = "apps/cli/src/main.ts";

/**
 * The OCR worker thread's script, compiled in as a second entrypoint (P2-T5, #77 item 3). With
 * `naming.entry` set to `[name].[ext]` it sits next to the entry as `ocr-worker.js`, the name
 * apps/cli's `ocrWorkerPath` gives tesseract's worker thread.
 */
export const OCR_WORKER_ENTRY = "packages/parse/src/ocr/ocr-worker.ts";

/** Where a target's binary goes, relative to the repo root: `dist/<target>/aa[.exe]`. */
export const outfile = (target: BuildTarget): string =>
  join("dist", target, binaryName(target)).split("\\").join("/");

/**
 * The BUILD-SPEC build command (`bun build --compile --minify --sourcemap=linked --bytecode
 * --no-compile-autoload-dotenv --no-compile-autoload-bunfig`) as `Bun.build` options, run in
 * process so the OCR pack's two needs can be met (#77 items 2 and 3): the OCR worker script as a
 * second entrypoint, and the `inlineTesseractWasm` plugin. The two `autoload` options stay off:
 * a stray `.env` or `bunfig.toml` in an evidence folder must not change the binary's behaviour.
 * `host` compiles for the machine running the build.
 */
export function buildConfig(target: BuildTarget, root: string): Bun.BuildConfig {
  return {
    entrypoints: [join(root, ENTRY), join(root, OCR_WORKER_ENTRY)],
    compile: {
      ...(target === "host" ? {} : { target }),
      outfile: join(root, outfile(target)),
      autoloadDotenv: false,
      autoloadBunfig: false,
    },
    naming: { entry: "[name].[ext]" },
    minify: true,
    sourcemap: "linked",
    bytecode: true,
    plugins: [inlineTesseractWasm],
  };
}
