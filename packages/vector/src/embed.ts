import {
  aaError,
  type Embedder,
  type EmbedRequest,
  err,
  ok,
  type Result,
  type VectorIndexHeader,
} from "@aa/core";
import { INT8_SCALE, quantise, storedDimensions } from "#src/quantise.ts";

/** The index (or a reply) belongs to another embedding model or size: rebuild it. */
export const INDEX_MISMATCH = aaError(
  "USER_CONFLICT",
  "The vector index was built with another embedding model; run aa index rebuild",
);

/** The header an embedding of this length from `model` and `serverModel` gives. */
export const headerFor = (
  model: string,
  serverModel: string | null,
  length: number,
): VectorIndexHeader => ({
  model,
  serverModel,
  dimensions: storedDimensions(length),
  quantisation: "int8",
});

/** True when two headers describe the same model, server model, size and quantisation. */
export const sameHeader = (a: VectorIndexHeader, b: VectorIndexHeader): boolean =>
  a.model === b.model &&
  a.serverModel === b.serverModel &&
  a.dimensions === b.dimensions &&
  a.quantisation === b.quantisation;

/**
 * Embeds documents (as they are, no instruction: BUILD-SPEC search pipeline step 3), up to
 * `MAX_EMBED_TEXTS` at once, and quantises each to the stored form of `expected`. A reply of
 * another model or size is INDEX_MISMATCH.
 */
export async function embedDocuments(
  embedder: Embedder,
  expected: VectorIndexHeader,
  request: EmbedRequest,
): Promise<Result<Int8Array<ArrayBuffer>[]>> {
  const reply = await embedder.embed(request);
  if (!reply.ok) return reply;
  const length = reply.value.vectors[0]?.length ?? 0;
  const got = headerFor(expected.model, reply.value.serverModel, length);
  if (!sameHeader(got, expected)) return err(INDEX_MISMATCH);
  return ok(reply.value.vectors.map((vector) => quantise(vector, expected.dimensions)));
}

/**
 * The cosine similarity, -1 to 1, of a unit query vector (`unitVector`) and the int8 vector of
 * `unit.length` components that starts at `at` in `vectors`.
 */
export function int8Similarity(unit: Float32Array, vectors: Int8Array, at = 0): number {
  let dot = 0;
  for (let d = 0; d < unit.length; d += 1) dot += (unit[d] ?? 0) * (vectors[at + d] ?? 0);
  return dot / INT8_SCALE;
}
