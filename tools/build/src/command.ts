import { join } from "node:path";
import { inlineTesseractWasm, stubInkDevtools } from "#src/plugins.ts";
import { type BuildTarget, binaryName, isWindowsTarget } from "#src/targets.ts";

/** CLI entry point compiled into the binary, relative to the repo root. */
export const ENTRY = "apps/cli/src/main.ts";

/**
 * The OCR worker thread's script, compiled in as a second entrypoint (P2-T5, #77 item 3). With
 * `naming.entry` set to `[name].[ext]` it sits next to the entry as `ocr-worker.js`, the name
 * packages/parse's `ocrWorkerPath` (ocr/script.ts) gives the OCR thread.
 */
export const OCR_WORKER_ENTRY = "packages/parse/src/ocr/ocr-worker.ts";

/** Default output folder, relative to the repo root; each target builds into `<outDir>/<target>/`. */
export const DIST = "dist";

/** Where a target's binary goes, relative to the repo root: `<outDir>/<target>/aa[.exe]`. */
export const outfile = (target: BuildTarget, outDir: string = DIST): string =>
  join(outDir, target, binaryName(target)).split("\\").join("/");

/**
 * Values for the module-location globals, so no build-machine path is compiled in. Bun inlines
 * `import.meta.url`, `import.meta.dir` and the rest, and CommonJS `__filename`, as the absolute
 * path each module had at build time (unpdf's pdf.js and tesseract.js-core's builds read them),
 * which put the checkout's path in the binary and made two checkouts build different binaries.
 * Here every module sees the place a non-inlining bundler would give it, the bundle itself:
 * Bun's embedded root (`/$bunfs/root`, `B:\~BUN\root` on Windows) and the binary in it. No
 * product code may depend on its own source path; packages/parse's OCR thread finds its worker
 * from its `import.meta.dir`, which is this embedded root in the binary.
 */
export function compiledPathDefines(target: BuildTarget): Record<string, string> {
  const windows = isWindowsTarget(target);
  const dir = windows ? "B:\\~BUN\\root" : "/$bunfs/root";
  const file = binaryName(target);
  const path = windows ? `${dir}\\${file}` : `${dir}/${file}`;
  const url = `file://${windows ? "/B:/~BUN/root" : dir}/${file}`;
  const values = {
    "import.meta.dir": dir,
    "import.meta.dirname": dir,
    __dirname: dir,
    "import.meta.path": path,
    "import.meta.filename": path,
    __filename: path,
    "import.meta.file": file,
    "import.meta.url": url,
  };
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]),
  );
}

/**
 * The BUILD-SPEC build command (`bun build --compile --format=esm --minify --sourcemap=linked
 * --bytecode --no-compile-autoload-dotenv --no-compile-autoload-bunfig`) as `Bun.build` options,
 * run in process so the build can take plugins and a second entrypoint (#77, all approved by the
 * owner on 2026-12-16): ESM output, because the default CommonJS bytecode output rejects the
 * top-level await in Ink and yoga-layout (item 1); the `stubInkDevtools` plugin, which keeps
 * Ink's DevTools hook out (item 2); and the OCR worker script as a second entrypoint with the
 * `inlineTesseractWasm` plugin (item 3).
 * The two `autoload` options stay off:
 * a stray `.env` or `bunfig.toml` in an evidence folder must not change the binary's behaviour.
 * `host` compiles for the machine running the build. `root` is the repo root; every input lies
 * under it, so the module paths the binary records are relative to it, never the checkout's
 * absolute path.
 */
export function buildConfig(
  target: BuildTarget,
  root: string,
  outDir: string = DIST,
): Bun.BuildConfig {
  return {
    entrypoints: [join(root, ENTRY), join(root, OCR_WORKER_ENTRY)],
    root,
    compile: {
      ...(target === "host" ? {} : { target }),
      outfile: join(root, outfile(target, outDir)),
      autoloadDotenv: false,
      autoloadBunfig: false,
    },
    naming: { entry: "[name].[ext]" },
    define: compiledPathDefines(target),
    format: "esm",
    minify: true,
    sourcemap: "linked",
    bytecode: true,
    plugins: [stubInkDevtools, inlineTesseractWasm],
  };
}
