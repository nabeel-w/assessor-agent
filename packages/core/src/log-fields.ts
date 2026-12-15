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

/** Event names are code constants such as `ingest.file_done`. */
export const LogEvent = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9]*(?:[._][a-z0-9]+)*$/);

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

export const LOG_FIELDS: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  ["durationMs", z.number().nonnegative()],
  ["count", count],
  ["sizeBytes", count],
  ["chunkCount", count],
  ["code", AaErrorCode],
  ["command", CliCommand],
  ["version", z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:alpha|beta|rc)\.\d{1,4})?$/)],
  ["platform", Platform],
  ["arch", Arch],
  ["exitCode", z.union(Object.values(EXIT_CODE).map((code) => z.literal(code)))],
  ["provider", ModelProvider],
  ["error", LoggedError],
]);

/** `--debug` adds detail, never free text: ids and resource figures only. */
export const DEBUG_LOG_FIELDS: ReadonlyMap<string, z.ZodType> = new Map<string, z.ZodType>([
  ...LOG_FIELDS,
  ["engagementId", EngagementId],
  ["chunkId", ChunkId],
  ["attempt", count],
  ["rssBytes", count],
  ["heapUsedBytes", count],
]);
