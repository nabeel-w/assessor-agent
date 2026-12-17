import {
  type ControlLabel,
  type ControlRunResult,
  type Embedder,
  type EvalLabels,
  type EvalRun,
  type EvidenceFileId,
  type EvidenceKind,
  type IsmId,
  type LlmPort,
  type ModelName,
  type ModelProvider,
  ok,
  type Result,
} from "@aa/core";
import { storeEvidence } from "@aa/guards";
import {
  hybridSearch,
  type KeywordHit,
  type KeywordIndex,
  openKeywordIndex,
  parseQuery,
  prepareVectorLeg,
} from "@aa/search";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import type { PackEngagement } from "#src/matrix/engagement.ts";
import { PROPOSE_PROMPT_VERSION } from "#src/matrix/prompt.ts";
import { type ProposeContext, proposeControl } from "#src/matrix/propose.ts";
import { packPath } from "#src/pack.ts";

/** The models one matrix entry runs with. */
export interface EntryModels {
  readonly chat: LlmPort;
  /** The embedding model and its configured name, or null for keyword search alone. */
  readonly embeddings: { readonly port: Embedder; readonly model: ModelName } | null;
  /** The chat model's provider id and name, and the version its server last reported. */
  readonly provider: ModelProvider;
  readonly model: string;
  readonly serverVersion: () => string | null;
}

export interface EntryRun {
  readonly label: string;
  readonly startedAt: string;
  readonly controls: readonly ControlLabel[];
  /** The controls asked for, when they are not all the labelled ones. */
  readonly scope: readonly IsmId[] | undefined;
}

/** Evidence spans shown to the model per control. */
const SPANS_PER_CONTROL = 8;

/** The best spans for a control's requirement: hybrid search, or keyword alone. */
async function spansFor(
  engagement: PackEngagement,
  keyword: KeywordIndex,
  models: EntryModels,
  control: ControlLabel,
): Promise<Result<KeywordHit[]>> {
  const query = parseQuery(control.topic);
  if (!query.ok) return query;
  const options = { limit: SPANS_PER_CONTROL, match: "any" } as const;
  if (models.embeddings === null) return keyword.search(query.value, options);
  const { store, session } = engagement;
  const { port, model } = models.embeddings;
  const leg = await prepareVectorLeg(store, session, port, model, control.topic);
  if (!leg.ok) return leg;
  return leg.value.ready
    ? hybridSearch(store, keyword, leg.value, query.value, options)
    : keyword.search(query.value, options);
}

/** Each evidence file's pack path, and its kind as the labels file it (for the quality caps). */
async function packFiles(engagement: PackEngagement, labels: EvalLabels) {
  const rows = await engagement.store.listFields(EVIDENCE_FILES_TABLE, ["id", "originalPath"]);
  if (!rows.ok) return rows;
  const kindByPath = new Map(labels.files.map((file) => [file.path, file.kind]));
  const paths = new Map<EvidenceFileId, string>();
  const kinds = new Map<EvidenceFileId, EvidenceKind>();
  for (const { id, originalPath } of rows.value) {
    const path = packPath(originalPath);
    paths.set(id, path);
    const kind = kindByPath.get(path);
    if (kind !== undefined) kinds.set(id, kind);
  }
  return ok({ paths, kinds });
}

/**
 * Runs one matrix entry over the ingested pack: for each control, search for its evidence, ask
 * the chat model for a proposal and check it with the guards. The run records the provider, the
 * model, its server's version and the prompt version, for the metrics harness.
 */
export async function runEntry(
  engagement: PackEngagement,
  labels: EvalLabels,
  models: EntryModels,
  run: EntryRun,
): Promise<Result<EvalRun>> {
  const keyword = await openKeywordIndex(engagement.store, engagement.session);
  if (!keyword.ok) return keyword;
  const synced = await keyword.value.sync();
  if (!synced.ok) return synced;
  const files = await packFiles(engagement, labels);
  if (!files.ok) return files;
  const context: ProposeContext = {
    chat: models.chat,
    evidence: storeEvidence(engagement.store, files.value.kinds),
    paths: files.value.paths,
  };
  const results: ControlRunResult[] = [];
  for (const control of run.controls) {
    const hits = await spansFor(engagement, keyword.value, models, control);
    if (!hits.ok) return hits;
    const result = await proposeControl(context, control, hits.value);
    if (!result.ok) return result;
    results.push(result.value);
  }
  return ok({
    formatVersion: 1,
    run: {
      label: run.label,
      provider: models.provider,
      model: models.model,
      serverVersion: models.serverVersion(),
      promptVersions: { propose: PROPOSE_PROMPT_VERSION },
      startedAt: run.startedAt,
    },
    ...(run.scope !== undefined && { controlScope: [...run.scope] }),
    controls: results,
  });
}
