import type { ChatReply } from "@aa/core";
import type { OpenAI } from "openai/client";
import type { ChatCompletionCreateParamsBase } from "openai/resources/chat/completions";
import type { Observed, Progress } from "#src/call.ts";
import { finishReasonOf, serverReport, WireChunk } from "#src/wire.ts";

export interface StreamedReply extends Observed {
  readonly reply: ChatReply;
}

/**
 * One streaming attempt: sends each text delta to `emit` as it arrives (marking the attempt as
 * no longer retryable) and returns the whole reply. Usage comes in the last chunk when the server
 * supports `stream_options.include_usage`; otherwise the token counts are null.
 */
export async function streamAttempt(
  client: OpenAI,
  params: ChatCompletionCreateParamsBase,
  signal: AbortSignal,
  progress: Progress,
  emit: (text: string) => void,
): Promise<StreamedReply> {
  const chunks = await client.chat.completions.create(
    { ...params, stream: true, stream_options: { include_usage: true } },
    { signal },
  );
  let content = "";
  let finish: unknown;
  let model: unknown;
  let fingerprint: unknown;
  let usage: WireChunk["usage"] = null;
  for await (const raw of chunks) {
    const chunk = WireChunk.parse(raw);
    model = chunk.model ?? model;
    fingerprint = chunk.system_fingerprint ?? fingerprint;
    usage = chunk.usage ?? usage;
    for (const choice of chunk.choices) {
      const text = choice.delta?.content;
      if (text) {
        content += text;
        progress.emitted = true;
        emit(text);
      }
      finish = choice.finish_reason ?? finish;
    }
  }
  // The openai stream ends quietly when its signal aborts: a cut-off stream is a cancel or a
  // timeout, never a whole reply (found by the llama-server contract tests, #110). A stream that
  // already sent its finish reason was whole, even if the signal aborted before the loop ended
  // (#121).
  if (finish === undefined) signal.throwIfAborted();
  const report = serverReport({ model, system_fingerprint: fingerprint, usage });
  const { promptTokens, completionTokens } = report;
  const finishReason = finishReasonOf(finish);
  return {
    report,
    outcome: "ok",
    reply: { content, toolCalls: [], finishReason, promptTokens, completionTokens },
  };
}
