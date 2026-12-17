import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AuditLog, createAuditLog } from "@aa/audit";
import {
  aaError,
  base32,
  EngagementId,
  type EvalLabels,
  err,
  MiB,
  memoryKeyStore,
  ok,
  type ParseOutput,
  type Result,
} from "@aa/core";
import {
  createAuditSigningKey,
  createEngagementKeys,
  type EngagementSession,
  randomBytes,
} from "@aa/crypto";
import { evidenceParser, ingestEvidence } from "@aa/ingest";
import { createParsers, mediaTypeForName } from "@aa/parse";
import { ENGAGEMENT_TABLE, type EngagementStore, openStore } from "@aa/store";
import { PACK_DIR } from "#src/pack.ts";

/**
 * A throwaway engagement holding the synthetic pack, for one evaluation run. It is NC, as the
 * pack's labels say, so a hosted model may read it (Amendment A1). Its passphrase is random and
 * never kept, and the keychain is not used: the engagement lives only as long as the run.
 */
export interface PackEngagement {
  readonly session: EngagementSession;
  readonly store: EngagementStore;
  readonly log: AuditLog;
}

/** The ISM release the evaluation engagement pins; no release is bundled yet (#21). */
export const EVAL_ISM_VERSION = "2026.12";

const parsers = new Map(createParsers().map((parser) => [parser.mediaType, parser]));

/**
 * The parsers the sandbox runs, called in this process: only the bundled pack, checked by
 * `checkSyntheticPack` first, is ever parsed here, so no hostile file reaches it.
 */
const inProcessParser = evidenceParser(
  async ({ mediaType, bytes }): Promise<Result<ParseOutput>> => {
    const parser = parsers.get(mediaType);
    return parser === undefined
      ? err(aaError("INTERNAL_UNEXPECTED", "No parser for a claimed media type"))
      : parser.parse(bytes);
  },
  64 * MiB,
);

async function newEngagement(
  dataRoot: string,
  labels: EvalLabels,
  endpoint: string,
): Promise<Result<PackEngagement>> {
  const engagementId = EngagementId.generate();
  const keys = await createEngagementKeys(
    { engagementId, passphrase: base32(randomBytes(20)), recovery: false },
    { keyStore: memoryKeyStore({ available: false }) },
  );
  if (!keys.ok) return keys;
  const { session } = keys.value;
  const store = await openStore(dataRoot, session);
  if (!store.ok) return store;
  const root = session.rootKey();
  if (!root.ok) return root;
  const signing = await createAuditSigningKey(root.value, engagementId);
  if (!signing.ok) return signing;
  const { organisation: name, classification } = labels.pack;
  const log = await createAuditLog({
    store: store.value,
    session,
    signingKey: signing.value.record,
    actor: "system",
    genesis: {
      action: "engagement.created",
      payload: { name, classification, ismVersion: EVAL_ISM_VERSION, endpoint, insecureLan: false },
    },
  });
  return log.ok ? ok({ session, store: store.value, log: log.value }) : log;
}

/**
 * A new NC engagement in `dataRoot` with the bundled pack ingested, as `aa ingest` stores it.
 * `endpoint` is the chat endpoint its creation records.
 */
export async function packEngagement(
  dataRoot: string,
  labels: EvalLabels,
  endpoint: string,
): Promise<Result<PackEngagement>> {
  const created = await newEngagement(dataRoot, labels, endpoint);
  if (!created.ok) return created;
  const { store, log } = created.value;
  const inserted = await store.insert(ENGAGEMENT_TABLE, {
    id: store.engagementId,
    name: labels.pack.organisation,
    classification: labels.pack.classification,
    ismVersion: EVAL_ISM_VERSION,
    createdAt: new Date().toISOString(),
  });
  if (!inserted.ok) return inserted;
  const ingested = await ingestEvidence({
    store,
    log,
    path: PACK_DIR,
    parse: inProcessParser,
    claimMediaType: mediaTypeForName,
  });
  return ingested.ok ? created : ingested;
}

/**
 * Runs `use` on a fresh pack engagement in a temporary folder of its own, which is closed, locked
 * and removed afterwards whatever happens.
 */
export async function withPackEngagement<T>(
  labels: EvalLabels,
  endpoint: string,
  use: (engagement: PackEngagement) => Promise<Result<T>>,
): Promise<Result<T>> {
  const dataRoot = await mkdtemp(join(tmpdir(), "aa-eval-matrix-"));
  const engagement = await packEngagement(dataRoot, labels, endpoint);
  try {
    return engagement.ok ? await use(engagement.value) : engagement;
  } finally {
    if (engagement.ok) {
      await engagement.value.store.close();
      engagement.value.session.lock();
    }
    await rm(dataRoot, { recursive: true, force: true });
  }
}
