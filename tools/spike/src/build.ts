import { join, resolve } from "node:path";
import { binaryName, TARGETS, type Target } from "@aa/tools-build/src/targets.ts";
import { TESSERACT_WORKER_ENTRY } from "#src/items/tesseract.ts";
import { errorMessage } from "#src/result.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..", "..");
const ENTRY = join(REPO_ROOT, "tools/spike/src/main.ts");
const OUT_DIR = join(REPO_ROOT, "dist/spike");

/** The six first-class targets; the -musl variants have no native runner in the spike matrix. */
export const SPIKE_TARGETS: readonly Target[] = TARGETS.filter((t) => !t.endsWith("-musl"));

/**
 * Workaround found by the spike: Ink 8 imports `react-devtools-core` (an optional peer that is not
 * installed) from a module that only runs when `DEV=true`. The bundler still has to resolve it, so
 * it is replaced with an empty module.
 */
const noDevtools: Bun.BunPlugin = {
  name: "stub-react-devtools-core",
  setup(build) {
    build.onResolve({ filter: /^react-devtools-core$/ }, () => ({
      path: "react-devtools-core",
      namespace: "spike-stub",
    }));
    build.onLoad({ filter: /.*/, namespace: "spike-stub" }, () => ({
      contents: "export default {};",
      loader: "js",
    }));
  },
};

/**
 * Workaround found by the spike: tesseract.js-core's default builds read their `.wasm` file from
 * the package folder at run time, which a compiled binary does not have. Each build ships a
 * `.wasm.js` twin with the WASM inlined; resolve to that instead.
 */
const inlineTesseractWasm: Bun.BunPlugin = {
  name: "inline-tesseract-wasm",
  setup(build) {
    build.onResolve({ filter: /^tesseract\.js-core\/tesseract-core[a-z-]*$/ }, (args) => ({
      path: Bun.resolveSync(`${args.path}.wasm.js`, args.resolveDir),
    }));
  },
};

/**
 * The BUILD-SPEC build command (minify, linked source map, bytecode, no .env or bunfig autoload),
 * cross-compiled from one host, plus the spike's workarounds: `format: "esm"` because Ink and
 * yoga-layout use top-level await, which the default CommonJS bytecode output rejects, and
 * tesseract.js's worker script as a second entrypoint so the binary can start it.
 */
async function buildTarget(target: Target): Promise<boolean> {
  const outfile = join(OUT_DIR, target, binaryName(target, "spike"));
  const result = await Bun.build({
    entrypoints: [ENTRY, join(REPO_ROOT, TESSERACT_WORKER_ENTRY)],
    compile: { target, outfile, autoloadDotenv: false, autoloadBunfig: false },
    naming: { entry: "[name].[ext]" },
    format: "esm",
    minify: true,
    sourcemap: "linked",
    bytecode: true,
    define: { "process.env.AA_SPIKE_COMPILED": JSON.stringify("1") },
    plugins: [noDevtools, inlineTesseractWasm],
  });
  for (const log of result.logs) process.stderr.write(`${log}\n`);
  process.stdout.write(`${result.success ? "built" : "failed"} ${outfile}\n`);
  return result.success;
}

async function main(argv: readonly string[]): Promise<number> {
  const targets = argv.length ? SPIKE_TARGETS.filter((t) => argv.includes(t)) : SPIKE_TARGETS;
  if (targets.length === 0) {
    process.stderr.write(`usage: build.ts [target]...\ntargets: ${SPIKE_TARGETS.join(", ")}\n`);
    return 1;
  }
  for (const target of targets) {
    if (!(await buildTarget(target))) return 3;
  }
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`spike build: internal error (${errorMessage(err)})\n`);
    process.exitCode = 3;
  },
);
