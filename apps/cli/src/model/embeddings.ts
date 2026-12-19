import { type AaErrorCode, ok, type Result } from "@aa/core";
import type { MemoryEmbedding } from "@aa/memory";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { type ModelClientDeps, modelClient } from "#src/model/client.ts";

/**
 * Setup errors that leave the search to the keyword leg (`model_setup_failed`): no API key
 * stored or in the named variable, or no OS keychain to read it from. Every other error, a
 * security refusal above all (a hosted model for a classified engagement, a host off the
 * allow-list), still fails the command.
 */
const SETUP_FALLBACK: ReadonlySet<AaErrorCode> = new Set([
  "USER_NOT_FOUND",
  "INTERNAL_KEYCHAIN_UNAVAILABLE",
]);

/**
 * The embeddings model a search runs its vector leg with (the one `aa model set --role
 * embeddings` configured), or why it runs without one: `--keyword-only` (`requested`), or no
 * model configuration recorded (`not_configured`), or a setup error in `SETUP_FALLBACK`
 * (`model_setup_failed`). `aa search`, `aa memory search` and the agent share it.
 */
export async function searchEmbedding(
  opened: OpenEngagement,
  keywordOnly: boolean,
  deps: ModelClientDeps,
): Promise<Result<MemoryEmbedding>> {
  if (keywordOnly) return ok({ reason: "requested" });
  if (opened.log.modelConfig === null) return ok({ reason: "not_configured" });
  const client = await modelClient(opened, "embeddings", deps);
  if (!client.ok) {
    return SETUP_FALLBACK.has(client.error.code) ? ok({ reason: "model_setup_failed" }) : client;
  }
  return ok({ embedder: client.value.port, model: client.value.endpoint.model });
}
