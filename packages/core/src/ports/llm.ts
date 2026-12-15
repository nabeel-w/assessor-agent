import type { Result } from "#src/result.ts";

export interface LlmMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

/** Chat and embeddings client for the one configured model endpoint. Refined in P5-T1. */
export interface LlmPort {
  complete(messages: readonly LlmMessage[]): Promise<Result<string>>;
  embed(texts: readonly string[]): Promise<Result<readonly Float32Array[]>>;
}
