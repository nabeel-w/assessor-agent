import { z } from "zod";
import { ModelProvider } from "#src/constants.ts";
import { ChunkId, MemoryItemId } from "#src/ids.ts";
import { PromptVersion } from "#src/ports/llm.ts";
import { ModelName, ModelRole } from "#src/schemas/model-provider.ts";
import { Count } from "#src/schemas/records.ts";

/**
 * The payloads of the audit events about model servers (split from audit.ts, #161): one model
 * call (`model.called`) and one probe of an engagement's endpoint by `aa doctor`
 * (`endpoint.probed`). Hosts, names, counts and outcomes only: never a prompt, a reply or a key.
 */

/** A model server's host (and port), as an entry records where a call or a probe went. */
export const ModelServerHost = z.string().min(1).max(300);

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
export const ModelCalledPayload = z.strictObject({
  role: ModelRole,
  operation: z.enum(["chat", "stream", "embed"]),
  provider: ModelProvider,
  host: ModelServerHost,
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

/**
 * The payload of an `endpoint.probed` entry: `aa doctor --engagement` asked one of the
 * engagement's model endpoints for its model list, with no key and no evidence (#161). Where it
 * went, whether it answered, its HTTP status and whether the connection was TLS.
 */
export const EndpointProbedPayload = z.strictObject({
  host: ModelServerHost,
  answered: z.boolean(),
  status: z.int().min(100).max(599).optional(),
  tls: z.boolean(),
});
export type EndpointProbedPayload = z.infer<typeof EndpointProbedPayload>;
