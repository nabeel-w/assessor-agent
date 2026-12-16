import type { AuditLog } from "@aa/audit";
import {
  BlobId,
  ChunkId,
  type Classification,
  type ClockPort,
  type EvidenceFile,
  EvidenceFileId,
  err,
  type MediaType,
  ok,
  type ParseFailure,
  type ParseOutput,
  type ParseStatus,
  type Result,
} from "@aa/core";
import { SANDBOX_ERRORS } from "@aa/sandbox";
import { CHUNKS_TABLE, type EngagementStore, EVIDENCE_FILES_TABLE, tableRecord } from "@aa/store";
import { type ChunkDraft, chunkSegments } from "#src/chunk.ts";
import { type EvidenceParser, failureOf, type MediaTypeClaim, NO_CLAIM } from "#src/parser.ts";
import { copyStream, hashStream, type ReadFailure, readWhole, sourceOf } from "#src/source.ts";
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
  /** The largest file sent to the parser: the sandbox's input limit. */
  readonly maxParseBytes: number;
  /** `knownKey` of every stored file, this run's included. */
  readonly known: Set<string>;
}

/** What became of one file. */
export type FileOutcome =
  | { readonly kind: "unchanged" }
  | { readonly kind: "not_stored"; readonly reason: ReadFailure }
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
const notStored = (reason: ReadFailure): FileOutcome => ({ kind: "not_stored", reason });

/** A file small enough to parse: read once, hashed, copied, then parsed from the same bytes. */
async function takeWhole(
  ctx: IngestContext,
  file: FoundFile,
): Promise<Result<Taken | FileOutcome>> {
  const read = await readWhole(file.absolutePath);
  if (!read.ok) return ok(notStored(read.error));
  const { bytes, sha256 } = read.value;
  // It grew past the parse limit after the walk measured it: take it on the next run.
  if (bytes.byteLength > ctx.maxParseBytes) return ok(notStored("changed_while_reading"));
  if (ctx.known.has(knownKey({ originalPath: file.storedPath, sha256 }))) return ok(UNCHANGED);
  const blobId = BlobId.generate();
  const written = await ctx.store.writeEvidence(blobId, sourceOf(bytes));
  if (!written.ok) return written;
  const declared = ctx.claim(file.storedPath) ?? NO_CLAIM;
  const parsed = await ctx.parse({ mediaType: declared, bytes });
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
): Promise<Result<Taken | FileOutcome>> {
  const hashed = await hashStream(file.absolutePath);
  if (!hashed.ok) return ok(notStored(hashed.error));
  const sha256 = hashed.value;
  if (ctx.known.has(knownKey({ originalPath: file.storedPath, sha256 }))) return ok(UNCHANGED);
  const blobId = BlobId.generate();
  const copied = await copyStream(ctx.store, blobId, file.absolutePath, sha256);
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
    const removed = await ctx.store.removeEvidence(taken.blobId);
    if (removed.ok) {
      await ctx.log.append("system", {
        action: "evidence.discarded",
        payload: { blobId: taken.blobId },
      });
    }
    return committed;
  }
  ctx.known.add(knownKey(evidence));
  return ok({ kind: "stored", status, failure, chunks: chunks.length, sizeBytes: taken.sizeBytes });
}

/** Takes one found file into the store, or says why not; an Err stops the whole run. */
export async function ingestFile(
  ctx: IngestContext,
  file: FoundFile,
): Promise<Result<FileOutcome>> {
  const taken =
    file.sizeBytes > ctx.maxParseBytes ? await takeStreamed(ctx, file) : await takeWhole(ctx, file);
  if (!taken.ok || taken.value.kind !== "taken") return taken as Result<FileOutcome>;
  return record(ctx, file, taken.value);
}
