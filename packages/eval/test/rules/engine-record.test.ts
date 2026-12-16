import { beforeAll, describe, expect, test } from "bun:test";
import { unwrap } from "@aa/audit/testing";
import { type EngineLogRow, promptVersion } from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import { type ModelStep, RULES, runTask, toMarkdown, toXlsx } from "@aa/rules";
import { readXlsx } from "hucre";
import { labelledFindings } from "./golden.ts";
import { ingestPack, type PackRun } from "./pack-engagement.ts";

/**
 * FR-50 and principle P5 on the synthetic pack: every rule runs with the model client stubbed to
 * throw, before any model step, and the task's output records which engine produced each part.
 */

let pack: PackRun;

beforeAll(async () => {
  pack = await ingestPack();
}, 60_000);

/** A model step that asks the stubbed client, as a P5 task's step would. */
function modelStep(llm: ReturnType<typeof throwingLlm>): ModelStep<string> {
  return {
    step: "Gap proposals",
    engine: { kind: "model", model: "stub", promptVersion: unwrap(promptVersion("gaps@1")) },
    run: async () => {
      const reply = await llm.chat({ messages: [{ role: "user", content: "synthetic" }] });
      return reply.ok ? { ok: true, value: reply.value.content ?? "" } : reply;
    },
  };
}

/** The labelled findings of every rule in `RULES` (two rules may share a requirement id). */
const allLabelled = () =>
  [...new Set(RULES.map((rule) => rule.id))].reduce(
    (sum, id) => sum + labelledFindings(pack, id).length,
    0,
  );

describe("rules before the model, on the synthetic pack", () => {
  test("every rule runs rules-only with the model client stubbed to throw", async () => {
    const llm = throwingLlm();
    const run = unwrap(
      await runTask(RULES, pack.input, { model: modelStep(llm), rulesOnly: true }),
    );
    expect(llm.calls()).toBe(0);
    expect(run.model).toBeUndefined();
    expect(run.rules.map((output) => output.ruleId)).toEqual(RULES.map((rule) => rule.id));
    const expected: EngineLogRow[] = [
      ...run.rules.map((output) => ({
        step: `${output.ruleId} ${output.title}`,
        engine: output.engine,
        status: "done" as const,
        findings: output.findings.length,
      })),
      {
        step: "Gap proposals",
        engine: { kind: "model", model: "stub", promptVersion: unwrap(promptVersion("gaps@1")) },
        status: "skipped",
        findings: 0,
      },
    ];
    expect(run.engineRecord.rows).toEqual(expected);
    expect(run.rules.map((output) => output.engine)).toEqual(RULES.map((rule) => rule.engine));
    expect(run.rules.flatMap((output) => output.findings)).toHaveLength(allLabelled());
  });

  test("a model step that throws fails alone; the rule outputs stand", async () => {
    const llm = throwingLlm();
    const run = unwrap(await runTask(RULES, pack.input, { model: modelStep(llm) }));
    expect(llm.calls()).toBe(1);
    expect(run.model?.ok).toBe(false);
    expect(run.engineRecord.rows.at(-1)?.status).toBe("failed");
    expect(run.rules.flatMap((output) => output.findings)).toHaveLength(allLabelled());
  });

  test("the Markdown and XLSX views name the engine of every output", async () => {
    const run = unwrap(await runTask(RULES, pack.input));
    const outputs = [...run.rules, run.engineRecord];
    const markdown = toMarkdown(outputs);
    for (const rule of RULES) expect(markdown).toContain(`Produced by: rules ${rule.id} v1`);
    const book = await readXlsx(unwrap(await toXlsx(outputs)));
    expect(book.sheets.map((sheet) => sheet.name)).toEqual([
      "Findings",
      ...RULES.map((rule) => `${rule.id} ${rule.title}`),
      "FR-50 Engine record",
    ]);
    expect(book.sheets[0]?.rows).toHaveLength(1 + allLabelled());
    expect(book.sheets[1]?.rows).toHaveLength(3 + pack.labels.files.length);
  });
});
