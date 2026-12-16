import { z } from "zod";
import { EngagementId } from "#src/ids.ts";
import { ParseFailure } from "#src/parse.ts";
import { Classification } from "#src/schemas/ism.ts";

const count = z.int().nonnegative();

/**
 * Why the folder walk left a path out (`aa ingest`): a symbolic link or junction (never followed,
 * so the walk cannot leave the folder or loop), a hidden file or folder (a name starting with a
 * dot; `--include-hidden` keeps them), or anything that is not a regular file or folder (a
 * socket, a pipe, a device).
 */
export const IngestSkipReason = z.enum(["symlink", "hidden", "special"]);
export type IngestSkipReason = z.infer<typeof IngestSkipReason>;

/**
 * Why a file has no text. Every `ParseFailure`, for files that were stored with
 * `parseStatus: "failed"`, and two for files that were not stored at all: `unreadable` (the
 * operating system refused to read it) and `changed_while_reading` (its bytes changed between
 * hashing and copying; ingest it again once nothing is writing to it).
 */
export const IngestFailure = z.enum([
  ...ParseFailure.options,
  "unreadable",
  "changed_while_reading",
]);
export type IngestFailure = z.infer<typeof IngestFailure>;

/**
 * One file the assessor has to look at: stored but `failed` or `needs_ocr`, or `not_stored`.
 * `path` is the file's path as stored (the ingested folder's name, then the path inside it, with
 * `/` between folders): the assessor's own file name, shown to them, never logged.
 */
export const IngestProblem = z.strictObject({
  path: z.string().min(1),
  status: z.enum(["failed", "needs_ocr", "not_stored"]),
  reason: IngestFailure.optional(),
});
export type IngestProblem = z.infer<typeof IngestProblem>;

/** `aa ingest --json` (BUILD-SPEC Appendix B: one schema per command in core). */
export const IngestReport = z.strictObject({
  engagementId: EngagementId,
  label: Classification,
  /** False when the run was stopped early; running the same command again carries on. */
  complete: z.boolean(),
  /** Regular files the walk found. */
  found: count,
  /** Stored by this run: `parsed`, `needs_ocr` and `failed` files alike. */
  stored: count,
  /** Already stored with the same path and SHA-256, so left as they were. */
  unchanged: count,
  skipped: z.record(IngestSkipReason, count),
  chunks: count,
  /** Bytes of the files stored by this run. */
  bytes: count,
  /** Evidence copies of an earlier, interrupted run that were removed (`evidence.discarded`). */
  discarded: count,
  problems: z.array(IngestProblem),
});
export type IngestReport = z.infer<typeof IngestReport>;
