import type { LlmMessage } from "@aa/core";

/**
 * Structured output for providers that do not honour `response_format: json_schema` (A1-T3;
 * decision 0002): the schema goes into the prompt as a JSON-only instruction instead, and the
 * reply is parsed with the same zod schema and repaired once, as on the `json_schema` path.
 */

/**
 * The instruction that asks for a reply matching `jsonSchema` and nothing else. The schema's
 * `$schema` dialect URI is left out: it tells the model nothing and is sent on every request and
 * repair turn (#120).
 */
export function jsonOnlyInstruction(jsonSchema: Record<string, unknown>): string {
  const { $schema: _dialect, ...schema } = jsonSchema;
  return [
    "Reply with only one JSON value that matches the JSON Schema below: no prose before or after it, no explanation and no Markdown code fence.",
    "JSON Schema:",
    JSON.stringify(schema),
  ].join("\n");
}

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

/** One fence around the whole reply; any language tag (`json`, `json5`, `jsonc`, `application/json`) or none. */
const FENCED = /^\s*```[\w./+-]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```\s*$/;
/** Every fenced block in a reply, for a reply with a short lead-in before its block. */
const BLOCK = /```[\w./+-]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g;
/** A reasoning model's thinking, when its server leaves it in the reply text. */
const THINKING = /^\s*<think>[\s\S]*?<\/think>/;

/** The one fenced block of a reply that is not itself JSON, or null for none or several. */
function onlyBlock(answer: string): string | null {
  if (/^\s*[[{]/.test(answer)) return null;
  const blocks = [...answer.matchAll(BLOCK)];
  return blocks.length === 1 ? (blocks[0]?.[1] ?? null) : null;
}

/**
 * The reply's text with a leading `<think>...</think>` block (a reasoning model's thinking, which
 * some servers leave in the text) removed, and then its JSON taken out of a Markdown code fence:
 * one fence around the whole reply (any language tag, such as `json5`), or the one fenced block
 * of a reply that starts with prose, such as a short lead-in sentence (#120). A reply that starts
 * as JSON is never cut, so a fence quoted inside a JSON string stays. Any other text is returned
 * as it is; the zod schema still decides.
 */
export const unfenced = (content: string): string => {
  const answer = content.replace(THINKING, "");
  return FENCED.exec(answer)?.[1] ?? onlyBlock(answer) ?? answer;
};
