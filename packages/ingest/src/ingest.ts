import type { AuditLog } from "@aa/audit";
import {
  aaError,
  Classification,
  type ClockPort,
  err,
  type IngestReport,
  ok,
  type Result,
  SuppliedBy,
  systemClock,
} from "@aa/core";
import { MAX_INPUT_BYTES } from "@aa/sandbox";
import { ENGAGEMENT_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE } from "@aa/store";
import { type IngestContext, ingestFile, knownKey } from "#src/ingest-file.ts";
import type { EvidenceParser, MediaTypeClaim } from "#src/parser.ts";
import { reportBuilder } from "#src/report.ts";
import { walkEvidence } from "#src/walk.ts";

/** Where one run of ingest has got to, after each file. */
export interface IngestProgress {
  readonly done: number;
  readonly total: number;
}

export interface IngestInput {
  /** The unlocked engagement's store and audit log. */
  readonly store: EngagementStore;
  readonly log: AuditLog;
  /** A folder or one file. */
  readonly path: string;
  /** Parses one file: `sandboxParser` in the product. */
  readonly parse: EvidenceParser;
  /** The media type a file name claims, sent with its bytes; without it no file claims any. */
  readonly claimMediaType?: MediaTypeClaim | undefined;
  /** The classification of this evidence (FR-12); by default the engagement's own. */
  readonly label?: Classification | undefined;
  /** Who supplied it (FR-12), as the assessor typed it. */
  readonly suppliedBy?: string | undefined;
  readonly includeHidden?: boolean | undefined;
  /**
   * Files larger than this are copied and hashed as a stream but not parsed (recorded as failed,
   * `input_too_large`); it must match the parser's input limit. By default the sandbox's 200 MB.
   */
  readonly maxParseBytes?: number | undefined;
  readonly clock?: ClockPort | undefined;
  /** Stops the run before its next file; the files done so far stay stored. */
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((progress: IngestProgress) => void) | undefined;
}

const BAD_SUPPLIER = aaError(
  "USER_INVALID_ARGUMENT",
  "The supplier must be 1 to 200 characters of text",
);
const ABOVE_ENGAGEMENT = aaError(
  "SECURITY_REFUSED",
  "Evidence labelled above the engagement's classification cannot be ingested into it",
);
const NO_ENGAGEMENT_ROW = aaError(
  "SECURITY_TAMPER_DETECTED",
  "The engagement's own record is missing",
);

const rank = (label: Classification) => Classification.options.indexOf(label);

/**
 * The label for this run: the one given, or the engagement's classification. Evidence above the
 * engagement's classification is refused (exit 2): the engagement, its folder and its model
 * endpoint were set up for that classification and no higher (PRD, Evidence handled outside its
 * authorised boundary).
 */
async function runLabel(
  store: EngagementStore,
  requested: Classification | undefined,
): Promise<Result<Classification>> {
  const engagement = await store.get(ENGAGEMENT_TABLE, store.engagementId);
  if (!engagement.ok) return engagement;
  if (engagement.value === null) return err(NO_ENGAGEMENT_ROW);
  const ceiling = engagement.value.classification;
  const label = requested ?? ceiling;
  return rank(label) > rank(ceiling) ? err(ABOVE_ENGAGEMENT) : ok(label);
}

/** Removes what an interrupted run left and records each copy removed; returns how many. */
async function discardLeftovers(store: EngagementStore, log: AuditLog): Promise<Result<number>> {
  const removed = await store.sweepEvidence();
  if (!removed.ok) return removed;
  for (const blobId of removed.value) {
    const audited = await log.append("system", {
      action: "evidence.discarded",
      payload: { blobId },
    });
    if (!audited.ok) return audited;
  }
  return ok(removed.value.length);
}

/** The path and hash of every stored file, so an unchanged file is not taken twice. */
async function knownFiles(store: EngagementStore): Promise<Result<Set<string>>> {
  const files = await store.list(EVIDENCE_FILES_TABLE);
  return files.ok ? ok(new Set(files.value.map(knownKey))) : files;
}

/**
 * `aa ingest` (P2-T6; FR-10, FR-12, FR-13): walks `path`, and for each file reads it once,
 * hashes it (SHA-256), skips it if a file with the same path and hash is stored, else writes its
 * encrypted copy, parses it in the sandbox, chunks its text, records `evidence.ingested` in the
 * audit log and commits its rows, one file at a time. A run that stops (a crash, Ctrl-C, a
 * failure) loses at most the file in hand: running it again sweeps that file's leftover copy,
 * skips what is stored and carries on. A file that cannot be read or parsed is reported and the
 * run goes on; a failure of the store or the audit log stops the run.
 */
export async function ingestEvidence(input: IngestInput): Promise<Result<IngestReport>> {
  const { store, log } = input;
  const supplier =
    input.suppliedBy === undefined ? undefined : SuppliedBy.safeParse(input.suppliedBy);
  if (supplier?.success === false) return err(BAD_SUPPLIER);
  const label = await runLabel(store, input.label);
  if (!label.ok) return label;
  const walked = await walkEvidence(input.path, { includeHidden: input.includeHidden });
  if (!walked.ok) return walked;
  const discarded = await discardLeftovers(store, log);
  if (!discarded.ok) return discarded;
  const known = await knownFiles(store);
  if (!known.ok) return known;

  const { files, skipped, unreadableFolders } = walked.value;
  const report = reportBuilder({
    engagementId: store.engagementId,
    label: label.value,
    found: files.length,
    skipped,
    discarded: discarded.value,
  });
  for (const folder of unreadableFolders) report.unreadableFolder(folder);
  const ctx: IngestContext = {
    store,
    log,
    parse: input.parse,
    claim: input.claimMediaType ?? (() => undefined),
    clock: input.clock ?? systemClock,
    label: label.value,
    suppliedBy: supplier?.data,
    maxParseBytes: input.maxParseBytes ?? MAX_INPUT_BYTES,
    known: known.value,
  };
  for (const [index, file] of files.entries()) {
    if (input.signal?.aborted === true) {
      report.stopEarly();
      break;
    }
    const outcome = await ingestFile(ctx, file);
    if (!outcome.ok) return outcome;
    report.add(file.storedPath, outcome.value);
    input.onProgress?.({ done: index + 1, total: files.length });
  }
  return ok(report.build());
}
