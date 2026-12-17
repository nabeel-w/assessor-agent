import { type Chunk, type EvidenceFileId, ok, type Result } from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE } from "@aa/store";
import type { RuleDocument, RuleInput } from "#src/input.ts";
import { loadRfis, loadSettings, type RuleContext, settingsInput } from "#src/settings.ts";

/**
 * The rule input of one unlocked engagement: every evidence file with its chunks, decrypted into
 * memory, and the rule settings and RFI log stored for it with `context` (settings.ts). Chunk ids
 * are read first from the clear columns, so each chunk is decrypted once, then grouped under its
 * file in id (creation) order.
 */
export async function loadRuleInput(
  store: EngagementStore,
  context: RuleContext = {},
): Promise<Result<RuleInput>> {
  const files = await store.list(EVIDENCE_FILES_TABLE);
  if (!files.ok) return files;
  const ids = await store.listFields(CHUNKS_TABLE, ["id", "fileId"]);
  if (!ids.ok) return ids;
  const chunks = new Map<EvidenceFileId, Chunk[]>(files.value.map((file) => [file.id, []]));
  for (const { id, fileId } of ids.value) {
    const chunk = await store.get(CHUNKS_TABLE, id);
    if (!chunk.ok) return chunk;
    if (chunk.value !== null) chunks.get(fileId)?.push(chunk.value);
  }
  const documents: RuleDocument[] = files.value.map((file) => ({
    file,
    chunks: chunks.get(file.id) ?? [],
  }));
  const settings = await loadSettings(store);
  if (!settings.ok) return settings;
  const rfis = await loadRfis(store);
  if (!rfis.ok) return rfis;
  return ok({ documents, ...settingsInput(settings.value, rfis.value, context) });
}
