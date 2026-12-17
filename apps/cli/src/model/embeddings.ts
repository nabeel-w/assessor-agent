import { ok, type Result } from "@aa/core";
import type { MemoryEmbedding } from "@aa/memory";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";

/**
 * The embeddings model a search runs its vector leg with (the one `aa model set --role
 * embeddings` configured), or why it runs without one: `--keyword-only` (`requested`), or no
 * model configuration recorded (`not_configured`). `aa search` and `aa memory search` share it.
 */
export async function searchEmbedding(
  opened: OpenEngagement,
  keywordOnly: boolean,
  deps: ModelClientDeps,
): Promise<Result<MemoryEmbedding>> {
  if (keywordOnly) return ok({ reason: "requested" });
  if (opened.log.modelConfig === null) return ok({ reason: "not_configured" });
  const client = await modelClient(opened, "embeddings", deps);
  if (!client.ok) return client;
  return ok({ embedder: client.value.port, model: client.value.endpoint.model });
}
