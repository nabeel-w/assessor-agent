import { type ModelKeyForgetReport, type ModelRole, ok, type Result } from "@aa/core";
import { deleteApiKey } from "@aa/llm";
import type { OpenEngagement } from "#src/engagement/session.ts";
import type { ModelClientDeps } from "#src/model/client.ts";
import { activeConfig } from "#src/model/config.ts";

/**
 * `aa model forget-key` (#128): removes the API key the OS keychain holds for the provider and
 * endpoint `role` is configured with. It is audited (`model.key_forgotten`) before the key goes,
 * as every delete is. The configuration is left as it is: a role that still names the keychain
 * needs a key again (`aa model set`) before its next call. A key stored for that provider and
 * endpoint is shared by every engagement that uses them, as the keychain entry names only those.
 */
export async function forgetModelKey(
  opened: OpenEngagement,
  role: ModelRole,
  deps: Pick<ModelClientDeps, "keyStore">,
): Promise<Result<ModelKeyForgetReport>> {
  const endpoint = activeConfig(opened.log).config[role];
  const recorded = await opened.log.append("assessor", {
    action: "model.key_forgotten",
    payload: { role, provider: endpoint.provider },
  });
  if (!recorded.ok) return recorded;
  const removed = await deleteApiKey(deps.keyStore, endpoint);
  if (!removed.ok) return removed;
  return ok({
    engagementId: opened.manifest.id,
    role,
    provider: endpoint.provider,
    host: new URL(endpoint.baseUrl).host,
    removed: removed.value,
  });
}
