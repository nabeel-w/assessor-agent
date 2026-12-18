import type { AskReport } from "@aa/core";
import type { ShellStore } from "@aa/ui";
import { renderAskText } from "#src/agent/render.ts";
import { askQuestion, BAD_QUESTION, MAX_QUESTION_CHARS } from "#src/commands/ask.ts";
import type { OpenEngagement } from "#src/engagement/session.ts";
import { shown } from "#src/output.ts";
import type { CommandDeps } from "#src/program.ts";
import { errorText } from "#src/tui/action.ts";

/** Who answered and from what, under the answer. */
const byLine = (report: AskReport): string =>
  `${report.model} · prompt ${report.promptVersion} · ${report.spans} span${report.spans === 1 ? "" : "s"}`;

/**
 * Shows `aa ask`'s report as a turn of the conversation: an answer with each verified quote and
 * its file (FR-21), or, when there is none, why, as the CLI says it. Client text is made
 * terminal-safe here, as the CLI's renderer does.
 */
export function showAnswer(store: ShellStore, report: AskReport): void {
  if (report.status === "answered" && report.answer !== undefined) {
    store.append({
      kind: "answer",
      text: shown(report.answer),
      citations: report.citations.map(({ span, file }) => ({
        file: shown(file),
        quote: shown(span.quote),
      })),
      by: byLine(report),
    });
    return;
  }
  const tone = report.status === "no-evidence" ? "warning" : "error";
  store.append({ kind: "output", title: "No answer", text: renderAskText(report).trimEnd(), tone });
}

/** A question typed in the input box: the user's turn, then the model's answer from the evidence. */
export async function chat(
  store: ShellStore,
  opened: OpenEngagement,
  deps: CommandDeps,
  question: string,
): Promise<void> {
  const typed = question.trim();
  store.append({ kind: "user", text: shown(typed) });
  if (typed === "" || typed.length > MAX_QUESTION_CHARS) {
    store.append({ kind: "notice", text: errorText(BAD_QUESTION), tone: "error" });
    return;
  }
  const result = await askQuestion(opened, deps, typed);
  if (result.ok) showAnswer(store, result.value);
  else
    store.append({
      kind: "output",
      title: "No answer",
      text: errorText(result.error),
      tone: "error",
    });
}
