import type { AuditEvent, AuditSigningKeyRecord, EngagementId } from "@aa/core";
import { createAuditSigningKey, type EngagementSession } from "@aa/crypto";
import { type EngagementStore, openStore } from "@aa/store";
import { newSession, tempDataRoot, unwrap } from "@aa/store/testing";
import { type AuditLog, openAuditLog } from "#src/index.ts";

/**
 * `@aa/audit/testing`: synthetic audited engagements for tests (test code only). Every event is
 * synthetic (guardrail 6).
 */
export { errorCode, rawSql, unwrap } from "@aa/store/testing";

export const CREATED: AuditEvent = {
  action: "engagement.created",
  payload: { name: "Synthetic Pty Ltd", classification: "P", ismVersion: "2026.12" },
};

/** The n-th synthetic event after the creation: unlocks and locks, alternating. */
export const laterEvent = (n: number): AuditEvent =>
  n % 2 === 0
    ? { action: "engagement.unlocked", payload: { via: "passphrase" } }
    : { action: "engagement.locked", payload: { reason: n % 3 === 0 ? "idle" : "manual" } };

/** One engagement with an open store, its audit signing key and its log. */
export interface AuditedEngagement {
  readonly dataRoot: string;
  readonly engagementId: EngagementId;
  readonly session: EngagementSession;
  readonly store: EngagementStore;
  readonly signingKey: AuditSigningKeyRecord;
  readonly publicKey: Uint8Array<ArrayBuffer>;
  readonly log: AuditLog;
  readonly databasePath: string;
  readonly sealPath: string;
  /** Opens the log again over the same store, as the next unlock would. */
  reopen(): ReturnType<typeof openAuditLog>;
}

/**
 * A new engagement whose log holds `entries` entries: its creation, then synthetic events. With
 * `entries` 0 the log is open but empty. By default it gets a data root of its own, removed when
 * the calling test's scope ends; pass `dataRoot` to keep it longer.
 */
export async function auditedEngagement(
  entries = 1,
  dataRoot?: string,
): Promise<AuditedEngagement> {
  const session = await newSession();
  dataRoot ??= await tempDataRoot();
  const store = unwrap(await openStore(dataRoot, session));
  const root = unwrap(session.rootKey());
  const { record, signer } = unwrap(await createAuditSigningKey(root, session.engagementId));
  const reopen = () => openAuditLog({ store, session, signingKey: record });
  const log = unwrap(await reopen());
  if (entries > 0) unwrap(await log.append("assessor", CREATED));
  for (let n = 1; n < entries; n++) unwrap(await log.append("system", laterEvent(n)));
  return {
    dataRoot,
    engagementId: session.engagementId,
    session,
    store,
    signingKey: record,
    publicKey: signer.publicKey,
    log,
    databasePath: store.paths.database,
    sealPath: store.paths.seal,
    reopen,
  };
}

/**
 * Opens the store of an audited engagement again after it was closed (for an edit on disk in
 * between), and opens its log over it.
 */
export async function openAgain(audited: AuditedEngagement) {
  const store = unwrap(await openStore(audited.dataRoot, audited.session));
  const log = await openAuditLog({
    store,
    session: audited.session,
    signingKey: audited.signingKey,
  });
  return { store, log };
}
