import { describe, expect, test } from "bun:test";
import type { InterviewQuestion } from "@aa/core";
import { unwrap } from "@aa/store/testing";
import fc from "fast-check";
import { interviewPacks } from "#src/rules/interview-packs.ts";
import { inputOf } from "./support.ts";

/** Synthetic questions only (guardrail 6). */

const QUESTIONS: InterviewQuestion[] = [
  {
    role: "Service desk",
    question: "How is a leaver's account disabled?",
    ismIds: ["ISM-0430"],
    bring: ["Leaver tickets for October"],
  },
  {
    role: "System owner",
    question: "Who approves privileged access?",
    ismIds: ["ISM-1507"],
    bring: ["Access request register"],
  },
  {
    role: "system  owner",
    question: "who approves privileged access",
    ismIds: ["ISM-1647", "ISM-1507"],
    bring: ["access request register", "Committee minutes"],
  },
  {
    role: "Administrators",
    question: "How are patches tested before deployment?",
    ismIds: ["ISM-1690"],
    bring: [],
  },
  {
    role: "System owner",
    question: "Where is the incident response plan kept?",
    ismIds: ["ISM-0043"],
    bring: ["Incident response plan (IRP-001)"],
  },
];

const run = async (interviews: readonly InterviewQuestion[]) =>
  unwrap(await interviewPacks.run({ ...inputOf(), interviews }));

describe("FR-46 interview packs", () => {
  test("groups questions by role and asks a question once for every control it serves", async () => {
    const output = await run(QUESTIONS);
    expect(output.rows).toEqual([
      {
        role: "Administrators",
        number: "1.1",
        question: "How are patches tested before deployment?",
        ismIds: ["ISM-1690"],
        bring: [],
        merged: 1,
      },
      {
        role: "Service desk",
        number: "2.1",
        question: "How is a leaver's account disabled?",
        ismIds: ["ISM-0430"],
        bring: ["Leaver tickets for October"],
        merged: 1,
      },
      {
        role: "System owner",
        number: "3.1",
        question: "Where is the incident response plan kept?",
        ismIds: ["ISM-0043"],
        bring: ["Incident response plan (IRP-001)"],
        merged: 1,
      },
      {
        role: "System owner",
        number: "3.2",
        question: "Who approves privileged access?",
        ismIds: ["ISM-1507", "ISM-1647"],
        bring: ["Access request register", "Committee minutes"],
        merged: 2,
      },
    ]);
    expect(output.findings).toEqual([]);
  });

  test("the same question under two roles stays in each role's pack", async () => {
    const output = await run([
      { ...QUESTIONS[3], role: "Administrators" } as InterviewQuestion,
      { ...QUESTIONS[3], role: "Service desk" } as InterviewQuestion,
    ]);
    expect(output.rows.map((row) => [row.role, row.number])).toEqual([
      ["Administrators", "1.1"],
      ["Service desk", "2.1"],
    ]);
  });

  test("the packs do not depend on the order the questions come in", async () => {
    const expected = (await run(QUESTIONS)).rows;
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(QUESTIONS, { minLength: QUESTIONS.length }),
        async (q) => {
          expect((await run(q)).rows).toEqual(expected);
        },
      ),
      { numRuns: 30 },
    );
  });

  test("with no questions there are no packs; the table and engine are still given", async () => {
    expect(unwrap(await interviewPacks.run(inputOf())).skippedFor).toBe("interviews");
    const output = unwrap(await interviewPacks.run({ ...inputOf(), interviews: [] }));
    expect(output.skippedFor).toBeUndefined();
    expect(output.rows).toEqual([]);
    expect(output.table.headers).toEqual([
      "Role",
      "No.",
      "Question",
      "Controls",
      "Bring",
      "Times asked",
    ]);
    expect(output.engine).toEqual({ kind: "rules", ruleId: "FR-46", version: 1 });
  });
});
