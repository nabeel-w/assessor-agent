import type { AuditLog } from "@aa/audit";
import {
  BlobId,
  ChunkId,
  type Classification,
  type ClockPort,
  type EvidenceFile,
  EvidenceFileId,
  err,
  type IngestFailure,
  type MediaType,
  ok,
  type ParseFailure,
  type ParseOutput,
  type ParseStatus,
  type Result,
  TRANSIENT_PARSE_FAILURES,
} from "@aa/core";
import { SANDBOX_ERRORS } from "@aa/sandbox";
import { CHUNKS_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE, tableRecord } from "@aa/store";
import { type ChunkDraft, chunkSegments } from "#src/chunk.ts";
import { type EvidenceParser, failureOf, type MediaTypeClaim, NO_CLAIM } from "#src/parser.ts";
import {
  copyStream,
  hashStream,
  type Original,
  openOriginal,
  readWhole,
  sourceOf,
} from "#src/source.ts";
import type { FoundFile } from "#src/walk.ts";

/** What one run of ingest shares across its files. */
export interface IngestContext {
  readonly store: EngagementStore;
  readonly log: AuditLog;
  readonly parse: EvidenceParser;
  readonly claim: MediaTypeClaim;
  readonly clock: ClockPort;
  readonly label: Classification;
  readonly suppliedBy: string | undefined;
  /** `knownKey` of every stored file, this run's included. */
  readonly known: Set<string>;
  /** Ctrl-C: a parse that fails once it is set was cut short, so its file is left for next time. */
  readonly signal: AbortSignal | undefined;
}

/**
 * What became of one file. `stopped`: the run was stopped while the file was being parsed, so it
 * was not recorded and the run ends; the next run takes it.
 */
export type FileOutcome =
  | { readonly kind: "unchanged" }
  | { readonly kind: "stopped" }
  | { readonly kind: "not_stored"; readonly reason: IngestFailure }
  | {
      readonly kind: "stored";
      readonly status: ParseStatus;
      readonly failure: ParseFailure | undefined;
      readonly chunks: number;
      readonly sizeBytes: number;
    };

/** A stored file is the same file when both its path and its SHA-256 are. */
export const knownKey = (file: Pick<EvidenceFile, "originalPath" | "sha256">): string =>
  `${file.sha256}:${file.originalPath}`;

/** An original that was read, hashed, copied and parsed, but not yet audited or committed. */
interface Taken {
  readonly kind: "taken";
  readonly blobId: BlobId;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly declared: MediaType;
  readonly parsed: Result<ParseOutput>;
}

const UNCHANGED: FileOutcome = { kind: "unchanged" };
const STOPPED: FileOutcome = { kind: "stopped" };
const notStored = (reason: IngestFailure): FileOutcome => ({ kind: "not_stored", reason });

/**
 * Removes a copy that no row will name, and records `evidence.discarded` for it as the next run's
 * sweep would; an Err (the copy or the log) stops the run.
 */
async function discardCopy(ctx: IngestContext, blobId: BlobId): Promise<Result<void>> {
  const removed = await ctx.store.removeEvidence(blobId);
  if (!removed.ok) return removed;
  const audited = await ctx.log.append("system", {
    action: "evidence.discarded",
    payload: { blobId },
  });
  return audited.ok ? ok(undefined) : audited;
}

/**
 * A file small enough to parse: read once, hashed, copied, then parsed from the same bytes. A
 * parse that fails because the run was stopped (Ctrl-C kills the parse child) or for a reason of
 * the machine's (`TRANSIENT_PARSE_FAILURES`) is not the file's verdict: its copy is discarded and
 * the file left for the next run.
 */
async function takeWhole(
  ctx: IngestContext,
  file: FoundFile,
  original: Original,
): Promise<Result<Taken | FileOutcome>> {
  const read = await readWhole(original, ctx.parse.maxInputBytes);
  if (!read.ok) return ok(notStored(read.error));
  const { bytes, sha256 } = read.value;
  if (ctx.known.has(knownKey({ originalPath: file.storedPath, sha256 }))) return ok(UNCHANGED);
  const blobId = BlobId.generate();
  const written = await ctx.store.writeEvidence(blobId, sourceOf(bytes));
  if (!written.ok) return written;
  const declared = ctx.claim(file.storedPath) ?? NO_CLAIM;
  const parsed = await ctx.parse({ mediaType: declared, bytes });
  if (!parsed.ok) {
    const failure = failureOf(parsed.error);
    const stopped = ctx.signal?.aborted === true;
    if (stopped || TRANSIENT_PARSE_FAILURES.has(failure)) {
      const discarded = await discardCopy(ctx, blobId);
      if (!discarded.ok) return discarded;
      return ok(stopped ? STOPPED : notStored(failure));
    }
  }
  return ok({ kind: "taken", blobId, sha256, sizeBytes: bytes.byteLength, declared, parsed });
}

/**
 * A file over the parse limit (BUILD-SPEC, Parser isolation: 200 MB): hashed and copied as a
 * stream, never held whole, and recorded as failed with `input_too_large`, as the sandbox
 * would refuse it.
 */
async function takeStreamed(
  ctx: IngestContext,
  file: FoundFile,
  original: Original,
): Promise<Result<Taken | FileOutcome>> {
  const hashed = await hashStream(original);
  if (!hashed.ok) return ok(notStored(hashed.error));
  const sha256 = hashed.value;
  if (ctx.known.has(knownKey({ originalPath: file.storedPath, sha256 }))) return ok(UNCHANGED);
  const blobId = BlobId.generate();
  const copied = await copyStream(ctx.store, blobId, original, sha256);
  if (copied.kind === "store_failed") return err(copied.error);
  if (copied.kind === "source_failed") return ok(notStored(copied.reason));
  const declared = ctx.claim(file.storedPath) ?? NO_CLAIM;
  const parsed = err(SANDBOX_ERRORS.input_too_large);
  return ok({ kind: "taken", blobId, sha256, sizeBytes: copied.sizeBytes, declared, parsed });
}

/** The parse result as stored: status, why it failed, media type, inventory and chunks. */
function parsedParts(taken: Taken) {
  if (!taken.parsed.ok) {
    const failure = failureOf(taken.parsed.error);
    const mediaType = taken.declared;
    return { status: "failed" as const, failure, mediaType, entries: undefined, drafts: [] };
  }
  const output = taken.parsed.value;
  const drafts: ChunkDraft[] = chunkSegments(output.segments);
  for (const entry of output.entries ?? [])
    drafts.push(...chunkSegments(entry.segments, entry.path));
  return {
    status: output.status === "needs_ocr" ? ("needs_ocr" as const) : ("parsed" as const),
    failure: undefined,
    mediaType: output.mediaType,
    entries: output.entries?.map(({ segments: _segments, ...entry }) => entry),
    drafts,
  };
}

/**
 * Audits, then commits, one taken file. The audit entry comes first so that a stored file is
 * never left unaudited: if the commit then fails, or the process ends before it, the copy is
 * removed (now, or by the next run's sweep) and `evidence.discarded` recorded for it.
 */
async function record(
  ctx: IngestContext,
  file: FoundFile,
  taken: Taken,
): Promise<Result<FileOutcome>> {
  const { status, failure, mediaType, entries, drafts } = parsedParts(taken);
  const evidence: EvidenceFile = {
    id: EvidenceFileId.generate(),
    blobId: taken.blobId,
    sha256: taken.sha256,
    originalPath: file.storedPath,
    mediaType,
    sizeBytes: taken.sizeBytes,
    ingestedAt: ctx.clock.now().toString(),
    parseStatus: status,
    label: ctx.label,
    ...(ctx.suppliedBy === undefined ? {} : { suppliedBy: ctx.suppliedBy }),
    ...(failure === undefined ? {} : { parseFailure: failure }),
    ...(entries === undefined ? {} : { entries }),
  };
  const chunks = drafts.map((draft) => ({ id: ChunkId.generate(), fileId: evidence.id, ...draft }));
  const { ingestedAt: _ingestedAt, entries: _entries, ...fields } = evidence;
  const payload = { ...fields, chunks: chunks.length, entries: entries?.length ?? 0 };
  const audited = await ctx.log.append("assessor", { action: "evidence.ingested", payload });
  if (!audited.ok) {
    await ctx.store.removeEvidence(taken.blobId);
    return audited;
  }
  const committed = await ctx.store.insertAll([
    tableRecord(EVIDENCE_FILES_TABLE, evidence),
    ...chunks.map((chunk) => tableRecord(CHUNKS_TABLE, chunk)),
  ]);
  if (!committed.ok) {
    const discarded = await discardCopy(ctx, taken.blobId);
    return discarded.ok ? committed : discarded;
  }
  ctx.known.add(knownKey(evidence));
  return ok({ kind: "stored", status, failure, chunks: chunks.length, sizeBytes: taken.sizeBytes });
}

/**
 * Opens the original once (source.ts) and takes it through that handle: whole if the walk found
 * it small enough to parse, else as a stream.
 */
async function take(ctx: IngestContext, file: FoundFile): Promise<Result<Taken | FileOutcome>> {
  const opened = await openOriginal(file);
  if (!opened.ok) return ok(notStored(opened.error));
  try {
    return file.sizeBytes > ctx.parse.maxInputBytes
      ? await takeStreamed(ctx, file, opened.value)
      : await takeWhole(ctx, file, opened.value);
  } finally {
    await opened.value.handle.close().catch(() => undefined);
  }
}

/** Takes one found file into the store, or says why not; an Err stops the whole run. */
export async function ingestFile(
  ctx: IngestContext,
  file: FoundFile,
): Promise<Result<FileOutcome>> {
  const taken = await take(ctx, file);
  if (!taken.ok || taken.value.kind !== "taken") return taken as Result<FileOutcome>;
  return record(ctx, file, taken.value);
}
