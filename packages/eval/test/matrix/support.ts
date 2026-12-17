import { EvalMatrix, type MatrixEntry, ModelEndpoint } from "@aa/core";
import { completion, embeddings, type Handler, type MockModelServer } from "@aa/llm/testing";

/**
 * Test support for the model matrix: matrix entries and a scripted model on the mock server of
 * `@aa/llm/testing` (127.0.0.1 only). Every reply is synthetic.
 */

/** Gemini's OpenAI-compatible endpoint, as the registry pins it; never called by these tests. */
export const GEMINI = ModelEndpoint.parse({
  provider: "gemini",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
  model: "gemini-3.1-flash-lite",
  apiKey: { from: "env", variable: "GEMINI_API_KEY" },
});

export const entry = (
  label: string,
  chat: ModelEndpoint,
  more: Partial<MatrixEntry> = {},
): MatrixEntry => ({
  label,
  tier: "laptop",
  chat,
  embeddings: null,
  minCallIntervalMs: 0,
  ...more,
});

export const matrixOf = (allowHosted: boolean, ...entries: MatrixEntry[]): EvalMatrix =>
  EvalMatrix.parse({ formatVersion: 1, allowHosted, entries });

/** One evidence span as the matrix shows it to the model. */
export interface ShownSpan {
  readonly spanId: string;
  readonly file: string;
  readonly text: string;
}

/** The control and evidence a chat request's body carries (its first user message). */
export function shownIn(body: unknown) {
  const { messages } = body as { messages: { role: string; content: string }[] };
  const question = messages.find((m) => m.role === "user")?.content ?? "{}";
  return JSON.parse(question) as { control: { ismId: string }; evidence: ShownSpan[] };
}

/** A proposal citing the first shown span with a quote of its opening text. */
export const citingFirstSpan = (evidence: readonly ShownSpan[], spanId?: string) => {
  const span = evidence[0];
  return JSON.stringify({
    outcome: span === undefined ? "No visibility" : "Effective",
    evidenceQuality: "Poor",
    rationale: "The cited evidence shows how the control operates.",
    citations:
      span === undefined ? [] : [{ chunkId: spanId ?? span.spanId, quote: span.text.slice(0, 60) }],
  });
};

/** A model that answers embeddings by default and every chat with `answer`'s reply. */
export const scriptedModel =
  (answer: (shown: ReturnType<typeof shownIn>) => string): Handler =>
  async (request) => {
    if (new URL(request.url).pathname.endsWith("/embeddings")) return embeddings()(request);
    return completion(answer(shownIn(await request.json())))(request);
  };

/** Scripts `handler` for every request the server will get in a test. */
export function always(server: MockModelServer, handler: Handler, times = 400): void {
  server.script(...Array.from({ length: times }, () => handler));
}
