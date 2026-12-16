/**
 * Shared facts about the encrypted search index (BUILD-SPEC, Local index, memory and embedding
 * store): used by `crypto` to blind tokens and seal vector shards, and by `search` and `vector`.
 */

/** Vectors per encrypted shard (BUILD-SPEC, Encryption formats, Vectors). */
export const VECTOR_SHARD_CAPACITY = 4096;

/** Dimensions an embedding is truncated to before it is stored (Qwen3-Embedding shortens). */
export const EMBEDDING_DIMENSIONS = 512;

/**
 * The one normal form of a search token, used both when indexing and when querying, so the same
 * word always blinds to the same value: lone surrogates become U+FFFD, then Unicode NFKC, then
 * lowercase, then NFKC again so the result is in NFKC whatever lowercasing did. Idempotent.
 * Splitting text into tokens is the tokeniser's job (`packages/search`), not this function's.
 */
export function normaliseToken(token: string): string {
  return token.toWellFormed().normalize("NFKC").toLowerCase().normalize("NFKC");
}
