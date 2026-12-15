import { z } from "zod";
import { Arch, CliCommand, ModelProvider, Platform } from "#src/constants.ts";
import { AaErrorCode, EXIT_CODE } from "#src/errors.ts";
import { ChunkId, EngagementId } from "#src/ids.ts";

/**
 * The redaction allow-list for logs and crash output (BUILD-SPEC, Data security, Runtime rules).
 * A field is logged only if its key is listed here and its value passes the key's schema.
 * Every string schema is a closed set or a narrow format, so free text (evidence, file names,
 * prompts, model replies, passphrases, keys) can never pass.
 */

export const LogLevel = z.enum(["debug", "info", "warn", "error"]);
export type LogLevel = z.infer<typeof LogLevel>;

/**
 * The closed set of log event names. An event name is never built from data: a free-text
 * pattern would let a lowercase file name, passphrase or hex key through as an "event".
 * A task that needs a new event adds it here, in the same change that first logs it.
 */
export const LogEvent = z.enum([
  "cli.start",
  "cli.exit",
  "cli.crash",
  "doctor.run",
  "doctor.check",
  "ingest.file_done",
  "ingest.file_skipped",
  "ingest.file_failed",
  /** Written by the logger itself in place of an event name that is not in this set. */
  "log.invalid_event",
  /** Written by the logger itself when building or writing a line failed. */
  "log.failed",
]);
export type LogEvent = z.infer<typeof LogEvent>;

export const INVALID_LOG_EVENT = "log.invalid_event" satisfies LogEvent;

/** The one fixed line the logger writes when anything about a log call throws. */
export const LOG_FAILED_LINE = `${JSON.stringify({ level: "error", event: "log.failed" satisfies LogEvent })}\n`;

export const REDACTED = "[redacted]";

const count = z.number().int().nonnegative();
/** Built-in error classes plus our own; any other name is redacted. */
const ErrorName = z.enum([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "AggregateError",
  "AbortError",
  "TimeoutError",
  "SystemError",
  "ZodError",
  "AaError",
]);
/** Operating-system error codes worth seeing in a log. */
const ErrnoCode = z.enum([
  "EACCES",
  "EBUSY",
  "EEXIST",
  "EISDIR",
  "EMFILE",
  "ENOENT",
  "ENOSPC",
  "ENOTDIR",
  "EPERM",
  "EPIPE",
  "EROFS",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
]);
const LoggedErrorCode = z.union([AaErrorCode, ErrnoCode]);

type ErrorLike = { readonly name?: unknown; readonly code?: unknown };

const isErrorLike = (value: unknown): value is ErrorLike =>
  value instanceof Error ||
  (typeof value === "object" &&
    value !== null &&
    AaErrorCode.safeParse((value as ErrorLike).code).success);

/** Reduces an Error or AaError to its name and code; message, stack and cause are dropped. */
function reduceError(error: ErrorLike): { name: string; code?: string } {
  const name = ErrorName.safeParse(error instanceof Error ? error.name : "AaError");
  const code = LoggedErrorCode.safeParse(error.code);
  return {
    name: name.success ? name.data : REDACTED,
    ...(code.success ? { code: code.data } : {}),
  };
}

const LoggedError = z.custom<ErrorLike>(isErrorLike).transform(reduceError);

/** A field allow-list: a frozen object with no prototype, so it cannot be changed at runtime. */
export type LogFieldAllowList = Readonly<Record<string, z.ZodType>>;

const freezeAllowList = (fields: Record<string, z.ZodType>): LogFieldAllowList =>
  Object.freeze(Object.assign(Object.create(null) as Record<string, z.ZodType>, fields));

/** The schema for an allow-listed key, or undefined; inherited keys never count. */
export const logFieldSchema = (allowList: LogFieldAllowList, key: string): z.ZodType | undefined =>
  Object.hasOwn(allowList, key) ? allowList[key] : undefined;

export const LOG_FIELDS = freezeAllowList({
  durationMs: z.number().nonnegative(),
  count,
  sizeBytes: count,
  chunkCount: count,
  code: AaErrorCode,
  command: CliCommand,
  version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:alpha|beta|rc)\.\d{1,4})?$/),
  platform: Platform,
  arch: Arch,
  exitCode: z.union(Object.values(EXIT_CODE).map((code) => z.literal(code))),
  provider: ModelProvider,
  error: LoggedError,
});

/** `--debug` adds detail, never free text: ids and resource figures only. */
export const DEBUG_LOG_FIELDS = freezeAllowList({
  ...LOG_FIELDS,
  engagementId: EngagementId,
  chunkId: ChunkId,
  attempt: count,
  rssBytes: count,
  heapUsedBytes: count,
});
