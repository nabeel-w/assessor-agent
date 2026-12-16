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

/** The optional peer that Ink imports only for React DevTools (`DEV=true`), never installed. */
export const DEVTOOLS_MODULE = "react-devtools-core";

/** The namespace the stand-in module lives in, as source maps name it (`aa-stub:<module>`). */
export const STUB_NAMESPACE = "aa-stub";

/**
 * Ink 8 imports `react-devtools-core`, an optional peer that is not installed, from a module that
 * only runs with `DEV=true` (platform spike, #77 item 2). The bundler still has to resolve it,
 * and `--external` would make the binary fail at start, so it compiles in as an empty module:
 * none of React DevTools, and no way to reach it, is in the binary.
 */
export const stubReactDevtools: Bun.BunPlugin = {
  name: "stub-react-devtools-core",
  setup(build) {
    build.onResolve({ filter: /^react-devtools-core$/ }, () => ({
      path: DEVTOOLS_MODULE,
      namespace: STUB_NAMESPACE,
    }));
    build.onLoad({ filter: /.*/, namespace: STUB_NAMESPACE }, () => ({
      contents: "export default {};",
      loader: "js",
    }));
  },
};
