import { z } from "zod";
import { ModelServerText } from "#src/schemas/audit.ts";
import { ModelName } from "#src/schemas/model-provider.ts";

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
