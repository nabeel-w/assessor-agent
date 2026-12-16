import { EMBEDDING_DIMENSIONS } from "@aa/core";

/** The int8 scale: a unit vector's components times this, rounded, fit in -127 to 127. */
export const INT8_SCALE = 127;

/**
 * The dimensions an embedding of `length` is stored at: the first `EMBEDDING_DIMENSIONS` (the
 * model's own shortening, BUILD-SPEC Vector store), or all of a shorter one, rounded down to a
 * whole byte of sign codes. Zero for an embedding too short to store.
 */
export const storedDimensions = (length: number): number =>
  Math.floor(Math.min(length, EMBEDDING_DIMENSIONS) / 8) * 8;

/** The first `dimensions` components of `embedding`, L2-normalised (all zero stays all zero). */
export function unitVector(embedding: Float32Array, dimensions: number): Float32Array {
  const unit = embedding.slice(0, dimensions);
  let squares = 0;
  for (const value of unit) squares += value * value;
  const norm = Math.sqrt(squares);
  if (norm > 0) for (let i = 0; i < unit.length; i += 1) unit[i] = (unit[i] ?? 0) / norm;
  return unit;
}

/** `embedding` truncated, L2-normalised and quantised to int8 (BUILD-SPEC Vector store). */
export function quantise(embedding: Float32Array, dimensions: number): Int8Array<ArrayBuffer> {
  const unit = unitVector(embedding, dimensions);
  const out = new Int8Array(dimensions);
  for (let i = 0; i < dimensions; i += 1) {
    out[i] = Math.max(-INT8_SCALE, Math.min(INT8_SCALE, Math.round((unit[i] ?? 0) * INT8_SCALE)));
  }
  return out;
}
