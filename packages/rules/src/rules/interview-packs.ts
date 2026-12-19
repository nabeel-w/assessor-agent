import { byCodeUnit, type InterviewPackRow, type InterviewQuestion, ok } from "@aa/core";
import { distinctSorted } from "#src/order.ts";
import { type Column, defineRule } from "#src/rule.ts";
import { evenText } from "#src/text.ts";

/**
 * FR-46, PRD task 10: interview packs by role. The open questions are grouped by the role to ask
 * (system owner, administrators, service desk); the same question asked for several controls is
 * asked once, with every control it serves; and each question lists what the person should bring.
 * Packs and questions are numbered "2.3" (pack 2, question 3) in a fixed order, so the same
 * questions always give the same packs. The wording is the questions'; the model may redraft it
 * later (Phase 5), never the grouping.
 */

/** A question's words, evened out, with its closing punctuation dropped. */
const questionKey = (question: string) => evenText(question).replace(/[\s?.!]+$/, "");

/** Groups `items` by `key`, keeping the first item's order of appearance for each group. */
function groupBy<T>(items: readonly T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()];
}

/** The form a group shows: the first in code-unit order, so input order cannot change it. */
const shownAs = (texts: readonly string[]) => [...texts].sort(byCodeUnit)[0] ?? "";

/** What to bring, once each whatever its case or spacing, in code-unit order. */
const bringList = (items: readonly string[]) =>
  groupBy(items, evenText)
    .map(shownAs)
    .sort((a, b) => byCodeUnit(evenText(a), evenText(b)));

interface Merged {
  readonly question: string;
  readonly ismIds: string[];
  readonly bring: string[];
  readonly merged: number;
}

function mergeQuestions(asked: readonly InterviewQuestion[]): Merged[] {
  return groupBy(asked, (item) => questionKey(item.question))
    .map((same) => ({
      question: shownAs(same.map((item) => item.question)),
      ismIds: distinctSorted(same.flatMap((item) => item.ismIds)),
      bring: bringList(same.flatMap((item) => item.bring)),
      merged: same.length,
    }))
    .sort(
      (a, b) =>
        byCodeUnit(a.ismIds[0] ?? "", b.ismIds[0] ?? "") || byCodeUnit(a.question, b.question),
    );
}

function packRows(questions: readonly InterviewQuestion[]): InterviewPackRow[] {
  const packs = groupBy(questions, (item) => evenText(item.role))
    .map((asked) => ({ role: shownAs(asked.map((item) => item.role)), asked }))
    .sort((a, b) => byCodeUnit(evenText(a.role), evenText(b.role)));
  return packs.flatMap(({ role, asked }, pack) =>
    mergeQuestions(asked).map((merged, index) => ({
      role,
      number: `${pack + 1}.${index + 1}`,
      ...merged,
    })),
  );
}

const COLUMNS: readonly Column<InterviewPackRow>[] = [
  { header: "Role", cell: (row) => row.role },
  { header: "No.", cell: (row) => row.number },
  { header: "Question", cell: (row) => row.question },
  { header: "Controls", cell: (row) => row.ismIds.join(", ") },
  { header: "Bring", cell: (row) => row.bring.join("; ") },
  { header: "Times asked", cell: (row) => row.merged },
];

export const interviewPacks = defineRule({
  id: "FR-46",
  version: 1,
  title: "Interview packs",
  kinds: [],
  columns: COLUMNS,
  needs: "interviews",
  evaluate: ({ interviews }) => ok({ rows: packRows(interviews), findings: [] }),
});
