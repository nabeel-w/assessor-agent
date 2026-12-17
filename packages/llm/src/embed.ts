import {
  aaError,
  type EmbedReply,
  type EmbedRequest,
  err,
  MAX_EMBED_TEXTS,
  ModelServerText,
  ok,
  type Result,
} from "@aa/core";
import type { OpenAI } from "openai/client";
import { z } from "zod";
import type { Observed } from "#src/call.ts";

/**
 * The OpenAI `/v1/embeddings` wire format: the request for an `EmbedRequest`, and the reply
 * checked with zod before any field is read, since a model server is not trusted to send the
 * shape its types promise.
 */

/** The longest vector a reply may carry; larger is a reply we refuse to hold. */
export const MAX_EMBEDDING_LENGTH = 8192;

const BAD_TEXTS = aaError(
  "USER_INVALID_ARGUMENT",
  `An embedding request has 1 to ${MAX_EMBED_TEXTS} texts, none of them empty`,
);

/** Ok when `request` has 1 to `MAX_EMBED_TEXTS` non-empty texts. */
export function checkEmbedRequest(request: EmbedRequest): Result<void> {
  const { texts } = request;
  const valid =
    Array.isArray(texts) &&
    texts.length > 0 &&
    texts.length <= MAX_EMBED_TEXTS &&
    texts.every((text) => typeof text === "string" && text.length > 0);
  return valid ? ok(undefined) : err(BAD_TEXTS);
}

const WireEmbeddings = z.object({
  model: z.unknown(),
  data: z
    .array(
      z.object({
        index: z.int().nonnegative(),
        embedding: z.array(z.number().refine(Number.isFinite)).min(1).max(MAX_EMBEDDING_LENGTH),
      }),
    )
    .min(1),
  usage: z.object({ prompt_tokens: z.int().nonnegative() }).nullish().catch(null),
});
type WireEmbeddings = z.infer<typeof WireEmbeddings>;

/** One vector per text, in the request's order, all of one length; else null. */
function orderedVectors(wire: WireEmbeddings, count: number): Float32Array[] | null {
  if (wire.data.length !== count) return null;
  const vectors = new Array<Float32Array | undefined>(count);
  for (const { index, embedding } of wire.data) {
    if (index >= count || vectors[index] !== undefined) return null;
    vectors[index] = Float32Array.from(embedding);
  }
  const length = vectors[0]?.length;
  const complete = vectors.every((vector) => vector !== undefined && vector.length === length);
  return complete ? (vectors as Float32Array[]) : null;
}

export interface Embedded extends Observed {
  readonly reply: EmbedReply;
}

/**
 * One embeddings attempt. Floats are asked for explicitly (the openai client otherwise asks for
 * base64 and decodes it itself). A reply that is not one finite vector per text, all of one
 * length, throws, so the call records it as `invalid_reply`.
 */
export async function embedAttempt(
  client: OpenAI,
  model: string,
  texts: readonly string[],
  signal: AbortSignal,
): Promise<Embedded> {
  const raw = await client.embeddings.create(
    { model, input: [...texts], encoding_format: "float" },
    { signal },
  );
  const wire = WireEmbeddings.parse(raw);
  const vectors = orderedVectors(wire, texts.length);
  if (vectors === null) throw new TypeError("the embeddings do not match the texts");
  const serverModel = ModelServerText.safeParse(wire.model).data ?? null;
  const promptTokens = wire.usage?.prompt_tokens ?? null;
  return {
    reply: { vectors, serverModel, promptTokens },
    report: { serverModel, serverVersion: null, promptTokens, completionTokens: null },
    outcome: "ok",
  };
}
