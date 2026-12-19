import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { decodedLength } from "#src/base64.ts";
import { MemoryItemId } from "#src/ids.ts";
import { ModelServerText } from "#src/schemas/audit-model-call.ts";
import { ModelName } from "#src/schemas/model-provider.ts";
import { Count } from "#src/schemas/records.ts";

/**
 * The vector index header (BUILD-SPEC, Vector store): which embedding model built the index, the
 * model name the server reported, the stored dimensions and the quantisation. Sealed under the
 * vector key with the shards. When the configured model, the reported name or the dimensions
 * change, search refuses the vector leg until `aa index rebuild` re-embeds.
 */
export const VectorIndexHeader = z.strictObject({
  model: ModelName,
  serverModel: ModelServerText.nullable(),
  dimensions: z.int().positive().multipleOf(8).max(4096),
  quantisation: z.literal("int8"),
});
export type VectorIndexHeader = z.infer<typeof VectorIndexHeader>;

/**
 * The embedding of one revision of a memory item: int8 components as base64, of the model and
 * size `header` names. Sealed like the item; a vector of another revision or model is embedded
 * again at the next search.
 */
export const MemoryVector = z
  .strictObject({
    id: plaintextAtRest(MemoryItemId),
    revision: Count.positive(),
    header: VectorIndexHeader,
    vector: z.base64(),
  })
  .refine(
    (stored) => decodedLength(stored.vector) === stored.header.dimensions,
    "the vector has the header's dimensions",
  );
export type MemoryVector = z.infer<typeof MemoryVector>;
