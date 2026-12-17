import { z } from "zod";
import { type AaError, aaError } from "#src/errors.ts";
import type { ChunkId, MemoryItemId } from "#src/ids.ts";
import { err, ok, type Result } from "#src/result.ts";
import type { AuditEvent } from "#src/schemas/audit.ts";

/**
 * `LlmPort` (BUILD-SPEC, `packages/llm` contract): the one interface to the chat and embedding
 * models. Nothing outside `packages/llm` knows which client sits behind it.
 */

/**
 * A prompt's version, `<name>@<n>` as `packages/agent/prompts/*.md` headers give it; audited.
 * Branded, so a bare string does not type-check: make one with `promptVersion`.
 */
export const PromptVersion = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}@\d{1,6}$/, "a prompt version is <name>@<number>")
  .brand<"PromptVersion">();
export type PromptVersion = z.infer<typeof PromptVersion>;

const BAD_PROMPT_VERSION = aaError(
  "USER_INVALID_ARGUMENT",
  "A prompt version is <name>@<number>, the name in lowercase letters, digits, '.', '_' or '-'",
);

/** `text` as a `PromptVersion`, or USER_INVALID_ARGUMENT when it is not `<name>@<n>`. */
export function promptVersion(text: string): Result<PromptVersion> {
  const parsed = PromptVersion.safeParse(text);
  return parsed.success ? ok(parsed.data) : err(BAD_PROMPT_VERSION);
}

/** A tool call the model asked for. `arguments` is the model's JSON text, for the caller to check. */
export interface LlmToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

export type LlmMessage =
  | { readonly role: "system" | "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string | null;
      readonly toolCalls?: readonly LlmToolCall[];
    }
  | { readonly role: "tool"; readonly toolCallId: string; readonly content: string };

/** A read-only tool offered to the model; its JSON schema is built from `input`. */
export interface LlmTool {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodType;
}

/**
 * What a call's audit entry records besides its sizes and token counts: the prompt version and
 * the ids of the chunks the request carries (BUILD-SPEC: audited by size and chunk ids, never
 * content).
 */
export interface LlmCallContext {
  readonly promptVersion?: PromptVersion;
  readonly chunkIds?: readonly ChunkId[];
  /** Engagement memory items whose text the call sends (P3-T3). */
  readonly memoryItemIds?: readonly MemoryItemId[];
}

export interface ChatRequest {
  readonly messages: readonly LlmMessage[];
  readonly tools?: readonly LlmTool[];
  readonly maxTokens?: number;
  /** Defaults to 0 (BUILD-SPEC). */
  readonly temperature?: number;
  readonly seed?: number;
  readonly signal?: AbortSignal;
  readonly context?: LlmCallContext;
}

/** A structured-output request: the reply must parse with `schema`, after one repair turn. */
export interface StructuredChatRequest<T> extends ChatRequest {
  readonly schema: z.ZodType<T>;
}

/** Streaming is for plain-text answers: no tools and no schema. */
export type StreamRequest = Omit<ChatRequest, "tools">;

export const FinishReason = z.enum(["stop", "length", "tool_calls", "content_filter", "other"]);
export type FinishReason = z.infer<typeof FinishReason>;

export interface ChatReply {
  readonly content: string | null;
  readonly toolCalls: readonly LlmToolCall[];
  readonly finishReason: FinishReason;
  readonly promptTokens: number | null;
  readonly completionTokens: number | null;
}

export interface StructuredChatReply<T> extends ChatReply {
  readonly output: T;
}

/** A stream yields text deltas and ends with exactly one `done` or `error`; it never throws. */
export type LlmStreamEvent =
  | { readonly type: "delta"; readonly text: string }
  | { readonly type: "done"; readonly reply: ChatReply }
  | { readonly type: "error"; readonly error: AaError };

/** The most texts one `embed` call takes (BUILD-SPEC: embedding runs in batches of 64). */
export const MAX_EMBED_TEXTS = 64;

/** Texts to embed: 1 to `MAX_EMBED_TEXTS`, each non-empty; `context` names their chunks. */
export interface EmbedRequest {
  readonly texts: readonly string[];
  readonly signal?: AbortSignal;
  readonly context?: LlmCallContext;
}

/**
 * One vector per text, in the request's order, all of one length; finite numbers as the server
 * sent them (not yet truncated or normalised). `serverModel` is the model the server reported,
 * recorded in the vector index header so a change of model is noticed.
 */
export interface EmbedReply {
  readonly vectors: readonly Float32Array[];
  readonly serverModel: string | null;
  readonly promptTokens: number | null;
}

export interface LlmPort {
  /** With `schema`, the reply's JSON parsed by it is `output`. */
  chat<T>(request: StructuredChatRequest<T>): Promise<Result<StructuredChatReply<T>>>;
  chat(request: ChatRequest): Promise<Result<ChatReply>>;
  stream(request: StreamRequest): AsyncIterable<LlmStreamEvent>;
  /** Embeddings from the server's `/v1/embeddings` (P3-T2). */
  embed(request: EmbedRequest): Promise<Result<EmbedReply>>;
}

/** The part of the port that search and the vector index need. */
export type Embedder = Pick<LlmPort, "embed">;

/**
 * Where the client records each model call. The wiring binds it to the engagement's audit log
 * (`@aa/audit`: `(event) => log.append("agent", event)`). The entry is written after the call:
 * a failed append (or a sink that throws) fails the call, but a stream's deltas have already
 * reached the caller by then, and a crash mid-call leaves no entry (review N1, open).
 */
export type LlmAuditSink = AuditSink;

/**
 * Where a package below `@aa/audit` records what it did: the caller binds it to the open log
 * (`(event) => log.append(actor, event)`). Engagement memory records its changes through one.
 */
export type AuditSink = (event: AuditEvent) => Promise<Result<unknown>>;
