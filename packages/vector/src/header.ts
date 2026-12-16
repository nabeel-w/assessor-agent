import { aaError, andThen, parseJson, type Result, VectorIndexHeader } from "@aa/core";
import { type AeadKey, columnAssociatedData, open, seal } from "@aa/crypto";

/** `aa1|vector_meta|value|header|1`: the sealed header opens only as the header. */
const HEADER_AD = columnAssociatedData({
  table: "vector_meta",
  column: "value",
  rowId: "header",
  schemaVersion: 1,
});

const MALFORMED = aaError("INTERNAL_PARSE_FAILED", "The vector index header is malformed");

/** The header sealed under the vector key. */
export const sealHeader = (
  key: AeadKey,
  header: VectorIndexHeader,
): Promise<Result<Uint8Array<ArrayBuffer>>> =>
  seal(key, new TextEncoder().encode(JSON.stringify(header)), HEADER_AD);

/** The header opened and checked; any change on disk fails to open. */
export async function openHeader(
  key: AeadKey,
  sealed: Uint8Array<ArrayBuffer>,
): Promise<Result<VectorIndexHeader>> {
  return andThen(await open(key, sealed, HEADER_AD), (bytes) =>
    parseJson(VectorIndexHeader, new TextDecoder().decode(bytes), () => MALFORMED),
  );
}

/** True when two headers describe the same model, server model, size and quantisation. */
export const sameHeader = (a: VectorIndexHeader, b: VectorIndexHeader): boolean =>
  a.model === b.model &&
  a.serverModel === b.serverModel &&
  a.dimensions === b.dimensions &&
  a.quantisation === b.quantisation;
