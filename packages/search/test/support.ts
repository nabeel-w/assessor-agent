/**
 * `@aa/search/testing`: test support for packages that search through `@aa/search` (test code
 * only). The synthetic embedder is the vector index's own, so every package's tests embed alike.
 */
export { SERVER_MODEL, wordEmbedder, wordVector } from "@aa/vector/testing";
