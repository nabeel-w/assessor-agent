import type { LlmMessage } from "@aa/core";

/**
 * Structured output for providers that do not honour `response_format: json_schema` (A1-T3;
 * decision 0002): the schema goes into the prompt as a JSON-only instruction instead, and the
 * reply is parsed with the same zod schema and repaired once, as on the `json_schema` path.
 */

/** The instruction that asks for a reply matching `jsonSchema` and nothing else. */
export const jsonOnlyInstruction = (jsonSchema: Record<string, unknown>): string =>
  [
    "Reply with only one JSON value that matches the JSON Schema below: no prose before or after it, no explanation and no Markdown code fence.",
    "JSON Schema:",
    JSON.stringify(jsonSchema),
  ].join("\n");

/**
 * `messages` with `instruction` in the leading system message: appended to the caller's own
 * system message when the conversation starts with one, otherwise as a new first message. Either
 * way there is one system message, at the start, which every provider's endpoint accepts.
 */
export function withInstruction(
  messages: readonly LlmMessage[],
  instruction: string,
): readonly LlmMessage[] {
  const [first, ...rest] = messages;
  if (first?.role === "system") {
    return [{ role: "system", content: `${first.content}\n\n${instruction}` }, ...rest];
  }
  return [{ role: "system", content: instruction }, ...messages];
}

const FENCED = /^\s*```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```\s*$/;
/** A reasoning model's thinking, when its server leaves it in the reply text. */
const THINKING = /^\s*<think>[\s\S]*?<\/think>/;

/**
 * The reply's text with a leading `<think>...</think>` block (a reasoning model's thinking, which
 * some servers leave in the text) and one surrounding Markdown code fence removed, as a model
 * asked for JSON in the prompt often wraps it; any other text is returned as it is. The zod
 * schema still decides.
 */
export const unfenced = (content: string): string => {
  const answer = content.replace(THINKING, "");
  return FENCED.exec(answer)?.[1] ?? answer;
};
