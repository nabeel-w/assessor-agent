import { z } from "zod";
import { plaintextAtRest } from "#src/at-rest.ts";
import { Base64Bytes } from "#src/base64.ts";
import { ModelProvider } from "#src/constants.ts";
import { aaError } from "#src/errors.ts";
import {
  AuditEntryId,
  BlobId,
  ChunkId,
  EngagementId,
  MemoryItemId,
  ProposalId,
  RfiId,
  ScopeMarkId,
} from "#src/ids.ts";
import { WrappedKey } from "#src/key-wraps.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { err, ok, type Result } from "#src/result.ts";
import { AgentToolName, ProposalStatus } from "#src/schemas/agent.ts";
import { AssessmentOutcome } from "#src/schemas/assessment.ts";
import { RfiStatus } from "#src/schemas/fieldwork.ts";
import { Classification, IsmId, IsmVersion } from "#src/schemas/ism.ts";
import { MemoryKind } from "#src/schemas/memory.ts";
import {
  ModelEndpointUrl,
  ModelName,
  ModelRole,
  ProviderConfig,
} from "#src/schemas/model-provider.ts";
import { GuardName, MAX_CITATIONS } from "#src/schemas/proposal.ts";
import {
  Count,
  Engagement,
  EVIDENCE_FILE_FIELDS,
  IsoInstant,
  Sha256Hex,
} from "#src/schemas/records.ts";
import { RuleSettingName, RulesExportFormat, RulesTask } from "#src/schemas/rule-settings.ts";
import {
  KeywordOnlyReason,
  MAX_SEARCH_HITS,
  SearchBackend,
  SearchMatch,
  SearchMode,
} from "#src/schemas/search.ts";
import { type RecoveryCodeCheck, redactSecretsDeep } from "#src/secrets.ts";

/**
 * The audit log (BUILD-SPEC Appendix A `AuditEntry`, principle P8, FR-36, SR-6). Every action is
 * one typed event: a closed action name and a payload schema of its own, so nothing but the
 * fields listed here can be recorded, and no field exists for a key, a passphrase or a code.
 * A task that audits a new action adds its event here, in the same change that first records it.
 */

/** Who acted (Appendix A). */
export const AuditActor = z.enum(["assessor", "agent", "system"]);
export type AuditActor = z.infer<typeof AuditActor>;

/** What `evidence.ingested` records of the file (its `ingestedAt` is the entry's own time). */
const { ingestedAt: _ingestedAt, ...ingestedFields } = EVIDENCE_FILE_FIELDS;

/** How a model call ended: `refused` never left the machine (allow-list, proxy, limits). */
export const ModelCallOutcome = z.enum([
  "ok",
  "refused",
  "cancelled",
  "timeout",
  "connection_error",
  "http_error",
  "invalid_reply",
]);
export type ModelCallOutcome = z.infer<typeof ModelCallOutcome>;

/** The most attempts one model call may make (our retry policy's `tries`); the entry records them. */
export const MAX_MODEL_CALL_ATTEMPTS = 10;

/** Text a model server reports about itself (its model name, its build), printable ASCII only. */
export const ModelServerText = z.string().regex(/^[\x21-\x7e]{1,128}$/);

/** The payload of a `model.called` entry (see `AuditEvent`). */
const ModelCalledPayload = z.strictObject({
  role: ModelRole,
  operation: z.enum(["chat", "stream", "embed"]),
  provider: ModelProvider,
  host: z.string().min(1).max(300),
  model: ModelName,
  serverModel: ModelServerText.nullable(),
  serverVersion: ModelServerText.nullable(),
  promptVersion: PromptVersion.nullable(),
  chunkIds: z.array(ChunkId).max(10_000),
  /** The engagement memory items whose text was sent (P3-T3); absent from older entries. */
  memoryItemIds: z.array(MemoryItemId).max(10_000).optional(),
  repair: z.boolean(),
  attempts: Count.max(MAX_MODEL_CALL_ATTEMPTS),
  requestBytes: Count,
  responseBytes: Count,
  promptTokens: Count.nullable(),
  completionTokens: Count.nullable(),
  durationMs: Count,
  outcome: ModelCallOutcome,
});

/**
 * The part of a `model.called` entry its caller supplies (`LlmCallContext`), checked as the entry
 * checks it. Parsing makes a frozen copy, so later changes to the caller's array cannot reach it.
 */
export const LlmCallContextSnapshot = z
  .object({
    promptVersion: PromptVersion.optional(),
    chunkIds: ModelCalledPayload.shape.chunkIds.readonly().optional(),
    memoryItemIds: z.array(MemoryItemId).max(10_000).readonly().optional(),
  })
  .readonly();
export type LlmCallContextSnapshot = z.infer<typeof LlmCallContextSnapshot>;

const event = <const A extends string, P extends z.ZodType>(action: A, payload: P) =>
  z.strictObject({ action: z.literal(action), payload });

/** How an engagement was unlocked: which one of its key wraps opened the data key. */
export const UnlockMethod = z.enum(["keychain", "passphrase", "recovery"]);
export type UnlockMethod = z.infer<typeof UnlockMethod>;

/**
 * Why a session locked: the assessor locked it (`manual`), the command that unlocked it ended
 * (`exit`), or the idle timer fired (`idle`). With no daemon (principle P6), each `aa` process is
 * one session, which locks and drops the keys at the latest when its command ends.
 */
export const LockReason = z.enum(["manual", "exit", "idle"]);
export type LockReason = z.infer<typeof LockReason>;

/** Every event the audit log takes, discriminated by its action. */
export const AuditEvent = z.discriminatedUnion("action", [
  /**
   * `aa init` (FR-1): the choices it stored. The name is the client's, so the payload is sealed.
   * The endpoint is here so the one in `engagement.toml` is checked against it at every unlock,
   * and `insecureLan` records that it is plain http to a LAN host, allowed by `--insecure-lan`
   * (BUILD-SPEC); it is false for https or loopback, even when the flag was passed.
   */
  event(
    "engagement.created",
    z.strictObject({
      name: Engagement.shape.name,
      classification: Classification,
      ismVersion: IsmVersion,
      endpoint: ModelEndpointUrl,
      insecureLan: z.boolean(),
    }),
  ),
  event("engagement.unlocked", z.strictObject({ via: UnlockMethod })),
  event("engagement.locked", z.strictObject({ reason: LockReason })),
  /**
   * `aa ingest` (FR-10, FR-12): one evidence file, with its hash, label and supplier (PRD, What
   * is logged), written just before its rows are committed. If the commit never happens (a crash,
   * a failed write), the next ingest finds the copy no row names and records `evidence.discarded`
   * for its blob, so the trail never claims a file the store does not hold.
   */
  event(
    "evidence.ingested",
    z.strictObject({
      ...ingestedFields,
      chunks: Count,
      entries: Count,
    }),
  ),
  /** An evidence copy that no stored file names (an ingest cut short) was removed. */
  event("evidence.discarded", z.strictObject({ blobId: BlobId })),
  /**
   * An unlock found a destruction record kept for this engagement, whose manifest still loads, and
   * removed it: a destroy stopped before its point of no return and could not withdraw it. Left
   * there, it would let a later re-run finish an erase that never began.
   */
  event("destroy.record_removed", z.strictObject({})),
  /**
   * One model call (BUILD-SPEC, `packages/llm` contract; P5-T1): where it went, the model the
   * server reported, the prompt version, the chunk ids sent, sizes and token counts. Never the
   * prompt, the reply or a key. A repair turn of structured output is its own call.
   */
  event("model.called", ModelCalledPayload),
  /**
   * `aa search` (P3-T1, P3-T2, FR-26): that a search ran, how, and how many chunks it indexed,
   * embedded and found. Counts only: never the query, which is the assessor's words about the
   * client's evidence. `keywordOnly` and `embedded` came with P3-T2, so older entries lack them.
   */
  event(
    "search.ran",
    z.strictObject({
      mode: SearchMode,
      keywordOnly: KeywordOnlyReason.optional(),
      backend: SearchBackend,
      match: SearchMatch,
      indexed: Count,
      embedded: Count.optional(),
      hits: Count.max(MAX_SEARCH_HITS),
    }),
  ),
  /**
   * `aa index rebuild` (P3-T2): the vector index was emptied and `embedded` chunks embedded again
   * with the configured embedding model. Counts only.
   */
  event("index.rebuilt", z.strictObject({ embedded: Count })),
  /**
   * `aa memory add|edit|delete` and items made from decisions (P3-T3): which item and its kind.
   * Never its text. A delete is recorded before the row goes, so the trail never misses one.
   */
  event("memory.added", z.strictObject({ id: MemoryItemId, kind: MemoryKind })),
  event("memory.edited", z.strictObject({ id: MemoryItemId, kind: MemoryKind })),
  event("memory.deleted", z.strictObject({ id: MemoryItemId, kind: MemoryKind })),
  /** `aa memory search` (P3-T3): counts only, as `search.ran`; never the query. */
  event(
    "memory.searched",
    z.strictObject({
      mode: SearchMode,
      keywordOnly: KeywordOnlyReason.optional(),
      match: SearchMatch,
      embedded: Count,
      hits: Count.max(MAX_SEARCH_HITS),
    }),
  ),
  /**
   * `aa model set`, or `aa init` with a provider chosen (Amendment A1, A1-T4): the whole model
   * configuration after the change, `--allow-hosted` included. Never a key: the config names only
   * where the key is found. The newest such entry is the engagement's configuration, so it is
   * sealed and signed into the chain like the endpoint `engagement.created` records.
   */
  event("model.configured", z.strictObject({ config: ProviderConfig })),
  /**
   * `aa rules set` (P3-T5): which rule settings the assessor changed, by name. Never their values,
   * which are client text (document titles, interview questions).
   */
  event("rules.settings_changed", z.strictObject({ settings: z.array(RuleSettingName).min(1) })),
  /**
   * `aa gaps --rules-only` and `aa rfi` (P3-T5, FR-50): that the rules ran, how many
   * were done and skipped, and how many findings they made. Counts only.
   */
  event(
    "rules.ran",
    z.strictObject({ task: RulesTask, done: Count, skipped: Count, findings: Count }),
  ),
  /**
   * A view of rule output was written in clear where the assessor pointed `--out` (BUILD-SPEC,
   * Runtime rules: that write is audited). The format and how many outputs; never the path.
   */
  event(
    "rules.exported",
    z.strictObject({ task: RulesTask, format: RulesExportFormat, outputs: Count }),
  ),
  /**
   * `aa audit export` (FR-36): the decrypted trail was written in clear where the assessor
   * pointed `--out` (BUILD-SPEC, Runtime rules). How many entries; never the path.
   */
  event("audit.exported", z.strictObject({ entries: Count.positive() })),
  /**
   * `aa seal` (FR-36): a sealed pack was written where the assessor pointed `--out`. How many
   * evidence files and pack files its signed manifest lists, the audit entries it covers, and
   * the manifest's SHA-256, which ties the pack to this trail. Never the path.
   */
  event(
    "engagement.sealed",
    z.strictObject({
      evidence: Count,
      files: Count.positive(),
      auditEntries: Count.positive(),
      manifestSha256: Sha256Hex,
    }),
  ),
  /** `aa rfi add` (FR-45): how many requests were raised, and whether drafted from the gaps. */
  event("rfi.raised", z.strictObject({ rfis: Count.positive(), fromGaps: z.boolean() })),
  /** `aa rfi answer` or `aa rfi close` (FR-45): which request, and its status now. */
  event("rfi.updated", z.strictObject({ rfiId: RfiId, status: RfiStatus })),
  /**
   * `aa controls diff --engagement` (FR-3): the assessor was shown what changed from the
   * engagement's pinned ISM release to another one. Counts only; the pin is not changed.
   */
  event(
    "ism.change_report",
    z.strictObject({
      from: IsmVersion,
      to: IsmVersion,
      added: Count,
      removed: Count,
      revised: Count,
    }),
  ),
  /**
   * `aa controls scope set` (FR-4): a control of the pinned release marked in or out of scope.
   * The reason is in the mark the id names, which is written just after this entry.
   */
  event(
    "control.scope_marked",
    z.strictObject({ markId: ScopeMarkId, ismId: IsmId, inScope: z.boolean() }),
  ),
  /**
   * The agent loop (P5-T3, FR-31): every step for one control, by counts, names and ids only;
   * never the control text, evidence, memory, prompts or the model's words. `agent.gathered`: the
   * rule findings, evidence spans and memory items put in the prompt. `agent.tool_called`: one
   * read-only tool call and how many results it gave the model (`refused`: unknown tool, bad input
   * or the budget of `MAX_TOOL_CALLS` used up; nothing ran). `agent.verified`: the guards on one
   * attempt and those that failed. `agent.proposed`: the record step, written just before the
   * `Proposal` is stored; it records a proposal, never an outcome.
   */
  event(
    "agent.gathered",
    z.strictObject({ ismId: IsmId, ruleFindings: Count, spans: Count, memoryItems: Count }),
  ),
  event(
    "agent.tool_called",
    z.strictObject({
      ismId: IsmId,
      tool: z.union([AgentToolName, z.literal("unknown")]),
      outcome: z.enum(["ok", "refused", "failed"]),
      results: Count,
    }),
  ),
  event(
    "agent.verified",
    z.strictObject({
      ismId: IsmId,
      attempt: z.int().min(1).max(2),
      passed: z.boolean(),
      failed: z.array(GuardName),
    }),
  ),
  event(
    "agent.proposed",
    z.strictObject({
      proposalId: ProposalId,
      ismId: IsmId,
      status: ProposalStatus,
      outcome: AssessmentOutcome.optional(),
      citations: Count.max(MAX_CITATIONS),
    }),
  ),
  /**
   * Entries were found after the signed head (an append that crashed before its seal was
   * written, and any `audit.resealed` entries of a recovery that crashed in turn), each was
   * authenticated with the data key, and the head was signed again. `signedEntries` and
   * `signedHead` are what the seal covered before, so the trail shows what was signed over.
   */
  event(
    "audit.resealed",
    z.strictObject({
      entries: Count.positive(),
      signedEntries: Count.positive(),
      signedHead: Sha256Hex,
    }),
  ),
]);
export type AuditEvent = z.infer<typeof AuditEvent>;
export type AuditAction = AuditEvent["action"];

const BAD_EVENT = aaError("USER_INVALID_ARGUMENT", "The audit event does not match its schema");

/**
 * An event as the audit log stores it: secret-shaped text redacted (`redactSecretsDeep`), then
 * parsed with `AuditEvent`. The log's `append` and the model client's pre-send check both use it,
 * so the two cannot drift. Without `isRecoveryCode` every recovery-code candidate is redacted:
 * more than the log redacts, never less.
 */
export function checkAuditEvent(
  event: unknown,
  isRecoveryCode?: RecoveryCodeCheck,
): Result<AuditEvent> {
  const parsed = AuditEvent.safeParse(redactSecretsDeep(event, isRecoveryCode));
  return parsed.success ? ok(parsed.data) : err(BAD_EVENT);
}

/** The action names, from the events above (one definition). */
export const AuditAction = z.enum(
  AuditEvent.options.map((option) => option.shape.action.value) as [AuditAction, ...AuditAction[]],
);

/** The first action of every engagement's log. */
export const GENESIS_AUDIT_ACTION = "engagement.created" satisfies AuditAction;

/**
 * The fields of an entry the store keeps in clear: its id, its sequence number and its chain
 * link, all of which we generate, so `aa audit verify` can check the chain with no key. When an
 * entry was written, by whom and what it records are sealed with the payload (issue #101): they
 * would show when the engagement was created, unlocked and locked. The entry's hash is not
 * stored: it is computed over the stored row, sealed columns included, and the next entry's
 * `prevHash` and the signed head in `audit/seal.json` hold it.
 */
export const AuditEntryHeader = z.strictObject({
  id: plaintextAtRest(AuditEntryId),
  seq: plaintextAtRest(Count),
  prevHash: plaintextAtRest(Sha256Hex),
});
export type AuditEntryHeader = z.infer<typeof AuditEntryHeader>;

/** One stored audit entry: its header in clear, and when, who, what and the payload sealed. */
export const AuditEntry = AuditEntryHeader.extend({
  at: IsoInstant,
  actor: AuditActor,
  action: AuditAction,
  payload: z.unknown(),
}).refine(
  (entry) => AuditEvent.safeParse({ action: entry.action, payload: entry.payload }).success,
  "The payload does not match its action",
);
export type AuditEntry = z.infer<typeof AuditEntry>;

/** Ed25519 public keys and signatures, as the plaintext files and `--public-key` give them. */
export const AuditPublicKey = Base64Bytes(32);
export const AuditSignature = Base64Bytes(64);

export const AUDIT_SEAL_FORMAT_VERSION = 1;

/**
 * `audit/seal.json`: the latest signed chain head (BUILD-SPEC, Engagement folder layout). Plain
 * text, so `aa audit verify` needs no key; every field is on the spec's plaintext list. The count
 * and the signing time show how many entries there are and when the last was written (the
 * owner accepted that on issue #101); the public key and the signature say nothing more.
 */
export const AuditSeal = z.strictObject({
  formatVersion: z.literal(AUDIT_SEAL_FORMAT_VERSION),
  engagementId: EngagementId,
  entries: Count.positive(),
  head: Sha256Hex,
  at: IsoInstant,
  publicKey: AuditPublicKey,
  signature: AuditSignature,
});
export type AuditSeal = z.infer<typeof AuditSeal>;

export const AUDIT_SIGNING_KEY_FORMAT_VERSION = 1;

/**
 * The audit signing key for `engagement.toml` (BUILD-SPEC, Key hierarchy): the Ed25519 seed
 * sealed under a subkey of DK, and its public key, which verifies the log offline.
 */
export const AuditSigningKeyRecord = z.strictObject({
  formatVersion: z.literal(AUDIT_SIGNING_KEY_FORMAT_VERSION),
  publicKey: AuditPublicKey,
  sealed: WrappedKey,
});
export type AuditSigningKeyRecord = z.infer<typeof AuditSigningKeyRecord>;

/** What `aa audit verify` found wrong, first problem only. */
export const AuditProblemKind = z.enum([
  /**
   * No `audit/seal.json`, though the engagement exists. Never recovered: `aa init` writes the
   * first seal before the engagement counts as created, so a missing seal is tampering.
   */
  "seal_missing",
  "seal_malformed",
  "seal_other_engagement",
  /** The seal's public key is not the one given to check against. */
  "public_key_mismatch",
  "signature_invalid",
  /** A stored row's clear fields are not a valid entry header, or a sealed column is not bytes. */
  "entry_malformed",
  /** A sequence number is missing, repeated or out of place: an entry deleted or moved. */
  "sequence_gap",
  /** An entry does not link to the one before it: an entry edited, moved or replayed. */
  "chain_broken",
  /** The last signed entry does not hash to the signed head: an entry edited. */
  "head_mismatch",
  /** Fewer entries than the seal signed: entries deleted from the end. */
  "truncated",
  /**
   * Entries after the signed head: a crashed append or an older seal put back. The next unlock
   * signs at most one such entry, plus the `audit.resealed` entries of a crashed recovery.
   */
  "unsigned_entries",
]);
export type AuditProblemKind = z.infer<typeof AuditProblemKind>;

/** `aa audit verify --json` (BUILD-SPEC Appendix B: one schema per command in core). */
export const AuditVerifyReport = z.strictObject({
  engagementId: EngagementId,
  /**
   * `intact`: every check passed against the public key given. `consistent`: every check passed,
   * but no public key was given, so the seal was checked with its own key; that proves the log is
   * self-consistent, not who signed it (anyone with file access could write and sign a new log).
   * `tampered`: a check failed; `problem` says which.
   */
  status: z.enum(["intact", "consistent", "tampered"]),
  /** Entries found in the database. */
  entries: Count,
  /** Entries the seal signed, once its signature verified. */
  signedEntries: Count.nullable(),
  /** The signed head hash, once its signature verified. */
  head: Sha256Hex.nullable(),
  signedAt: IsoInstant.nullable(),
  /** SHA-256 of the public key that verified the seal, to compare with a recorded copy. */
  publicKeyFingerprint: Sha256Hex.nullable(),
  /** True when the caller gave the public key; false when the seal's own key was used. */
  pinned: z.boolean(),
  problem: z.strictObject({ kind: AuditProblemKind, seq: Count.nullable() }).nullable(),
});
export type AuditVerifyReport = z.infer<typeof AuditVerifyReport>;
