/**
 * tesseract.js-core's builds read their `.wasm` file from the package folder at run time, which
 * a compiled binary does not have (platform spike, #77 item 3). Each build ships a `.wasm.js`
 * twin with the WASM inlined. tesseract.js loads one of six builds by CPU feature; the binary
 * carries two, so it does not grow by all six: every SIMD build (relaxed SIMD included) resolves
 * to the SIMD LSTM-only build and every other to the plain LSTM-only build. The OCR engine only
 * ever asks for LSTM (`OEM.LSTM_ONLY`), the only model in the bundled language data.
 */
export const CORE_BUILDS = {
  simd: "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  plain: "tesseract.js-core/tesseract-core-lstm.wasm.js",
} as const;

/** The inlined build a `tesseract.js-core/tesseract-core*` specifier is compiled as. */
export const coreBuildFor = (specifier: string): string =>
  specifier.includes("simd") ? CORE_BUILDS.simd : CORE_BUILDS.plain;

export const inlineTesseractWasm: Bun.BunPlugin = {
  name: "inline-tesseract-wasm",
  setup(build) {
    build.onResolve({ filter: /^tesseract\.js-core\/tesseract-core[a-z-]*$/ }, (args) => ({
      path: Bun.resolveSync(coreBuildFor(args.path), args.resolveDir),
    }));
  },
};

/** The namespace stand-in modules live in, as source maps name them (`aa-stub:<module>`). */
export const STUB_NAMESPACE = "aa-stub";

/** The stand-in for Ink's DevTools module, as `aa-stub:<this>` in the source map. */
export const INK_DEVTOOLS_STUB = "ink-devtools";

/** The file of Ink's reconciler, the one module that imports Ink's `./devtools.js`. */
const INK_RECONCILER = /[\\/]node_modules[\\/]ink[\\/]build[\\/]reconciler\.js$/;

/**
 * With `DEV=true`, Ink 8's reconciler checks that `react-devtools-core` resolves, which in a
 * compiled binary means a `node_modules` folder in the working folder, and then dynamically
 * imports its own `build/devtools.js` (platform spike, #77 item 2; PR #105 review B1). That
 * module imports `react-devtools-core` (an optional peer, never installed) and
 * `build/is-devtools-reachable.js`, which opens a WebSocket to `localhost:8097`. The plugin loads
 * `./devtools.js`, only as imported from Ink's own `build/reconciler.js`, as an empty module, so
 * none of Ink's DevTools hook, its reachability check or React DevTools is in the binary and
 * `DEV=true` connects nowhere. Nothing else imports `react-devtools-core`, so the build needs no
 * stand-in for it; if a later Ink imports it from another file, the build fails to resolve it.
 */
export const stubInkDevtools: Bun.BunPlugin = {
  name: "stub-ink-devtools",
  setup(build) {
    build.onResolve({ filter: /^\.\/devtools\.js$/ }, (args) =>
      INK_RECONCILER.test(args.importer)
        ? { path: INK_DEVTOOLS_STUB, namespace: STUB_NAMESPACE }
        : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: STUB_NAMESPACE }, () => ({
      contents: "export {};",
      loader: "js",
    }));
  },
};
