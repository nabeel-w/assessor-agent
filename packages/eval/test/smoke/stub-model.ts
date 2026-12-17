import {
  aaError,
  type ChatReply,
  type ChatRequest,
  err,
  type LlmPort,
  ok,
  type ProposalDraft,
  type Result,
  type StructuredChatReply,
  type StructuredChatRequest,
} from "@aa/core";

/**
 * The stub model of the smoke run: no network, no weights, an answer key. It reads which control
 * it is asked about from the prompt (`stubPrompt`, or the agent loop's `control`) and answers with that control's draft as JSON,
 * parsed with the request's schema as a structured-output server's reply would be. A control can
 * carry a faulty first draft, so the guards and the one retry run as they would on a real model.
 */

/** The answer to one control: `draft`, after `firstDraft` on the first attempt if it is given. */
export interface StubAnswer {
  readonly draft: ProposalDraft;
  readonly firstDraft?: ProposalDraft;
}

/** The prompt the smoke run sends for one control; the stub reads the control id from it. */
export const stubPrompt = (ismId: string, topic: string): ChatRequest["messages"] => [
  { role: "system", content: "Propose an outcome for the control from the evidence (stub)." },
  { role: "user", content: JSON.stringify({ ismId, topic }) },
];

function askedControl(request: ChatRequest): string | undefined {
  const first = request.messages.find((message) => message.role === "user");
  if (first?.role !== "user") return undefined;
  try {
    const asked = JSON.parse(first.content) as { ismId?: string; control?: { ismId?: string } };
    return asked.ismId ?? asked.control?.ismId;
  } catch {
    return undefined;
  }
}

const reply = (content: string): ChatReply => ({
  content,
  toolCalls: [],
  finishReason: "stop",
  promptTokens: null,
  completionTokens: null,
});

const noAnswer = aaError(
  "INTERNAL_MODEL_REPLY_INVALID",
  "The stub model has no answer for this prompt",
);

/** A model client that answers from `answers`, by control id; `calls` counts its chat calls. */
export function stubModel(
  answers: ReadonlyMap<string, StubAnswer>,
): LlmPort & { readonly calls: () => number } {
  let calls = 0;
  async function chat(
    request: ChatRequest | StructuredChatRequest<unknown>,
  ): Promise<Result<ChatReply | StructuredChatReply<unknown>>> {
    calls += 1;
    const id = askedControl(request);
    const answer = id === undefined ? undefined : answers.get(id);
    if (answer === undefined) return err(noAnswer);
    const retry = request.messages.some((message) => message.role === "assistant");
    const content = JSON.stringify(retry ? answer.draft : (answer.firstDraft ?? answer.draft));
    if (!("schema" in request)) return ok(reply(content));
    const output = request.schema.safeParse(JSON.parse(content));
    return output.success ? ok({ ...reply(content), output: output.data }) : err(noAnswer);
  }
  const unused = (): never => {
    throw new Error("the smoke run's stub model only answers chat calls");
  };
  return { chat: chat as LlmPort["chat"], stream: unused, embed: unused, calls: () => calls };
}
