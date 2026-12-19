import { type Chunk, type EvidenceFileId, ok, type Result } from "@aa/core";
import { CHUNKS_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE } from "@aa/store";
import type { RuleDocument, RuleInput } from "#src/input.ts";
import { loadRfis, loadSettings, type RuleContext, settingsInput } from "#src/settings.ts";

/**
 * The rule input of one unlocked engagement: every evidence file with its chunks, decrypted into
 * memory, and the rule settings and RFI log stored for it with `context` (settings.ts). The chunks
 * are read in one pass in id (creation) order and grouped under their file (#134), not fetched
 * one by one.
 */
export async function loadRuleInput(
  store: EngagementStore,
  context: RuleContext = {},
): Promise<Result<RuleInput>> {
  const files = await store.list(EVIDENCE_FILES_TABLE);
  if (!files.ok) return files;
  const stored = await store.list(CHUNKS_TABLE);
  if (!stored.ok) return stored;
  const chunks = new Map<EvidenceFileId, Chunk[]>(files.value.map((file) => [file.id, []]));
  for (const chunk of stored.value) chunks.get(chunk.fileId)?.push(chunk);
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
