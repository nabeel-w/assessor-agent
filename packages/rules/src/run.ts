import {
  aaError,
  definedFields,
  type EngineLogRow,
  type EngineStepStatus,
  err,
  type ModelEngine,
  ok,
  type Result,
} from "@aa/core";
import type { RuleInput } from "#src/input.ts";
import { defineRule, type Rule, type RuleOutput } from "#src/rule.ts";
import { engineText } from "#src/views/tables.ts";

/**
 * FR-50: deterministic rules run before any model call, and every task's output records which
 * engine produced it (principle P5). `runTask` runs every rule first, then the task's model step
 * (if any) with the rules' output as its input; the engine record lists each step, its engine
 * and how it ended, and is itself a rule output with the same views.
 */

/** A task's model step. It gets the finished rule outputs; it is built by the caller with its `LlmPort`. */
export interface ModelStep<T> {
  /** What the step does, as the engine record names it: "Gap proposals". */
  readonly step: string;
  readonly engine: ModelEngine;
  readonly run: (rules: readonly RuleOutput[]) => Promise<Result<T>>;
}

export interface TaskOptions<T> {
  readonly model?: ModelStep<T> | undefined;
  /** `--rules-only`: the model step is recorded as skipped and never called. */
  readonly rulesOnly?: boolean | undefined;
}

/** A task's outputs: every rule's, the model step's result if it ran, and the engine record. */
export interface TaskRun<T> {
  readonly rules: readonly RuleOutput[];
  readonly model?: Result<T>;
  readonly engineRecord: RuleOutput<EngineLogRow>;
}

const engineRecordRule = (rows: readonly EngineLogRow[]) =>
  defineRule({
    id: "FR-50",
    version: 1,
    title: "Engine record",
    kinds: [],
    columns: [
      { header: "Step", cell: (row: EngineLogRow) => row.step },
      { header: "Engine", cell: (row) => row.engine.kind },
      { header: "Produced by", cell: (row) => engineText(row.engine) },
      { header: "Status", cell: (row) => row.status },
      { header: "Findings", cell: (row) => row.findings },
      { header: "Skipped for want of", cell: (row) => row.skippedFor },
    ],
    evaluate: () => ok({ rows, findings: [] }),
  });

/**
 * Runs `rules` in order over `input`, each given the outputs before it; the first rule that fails
 * fails the run. A rule skipped for want of a setting is an output, not a failure.
 */
export async function runRules(
  rules: readonly Rule[],
  input: RuleInput,
): Promise<Result<RuleOutput[]>> {
  const outputs: RuleOutput[] = [];
  for (const rule of rules) {
    const output = await rule.run(input, outputs);
    if (!output.ok) return output;
    outputs.push(output.value);
  }
  return ok(outputs);
}

/** The model step's result; a step that throws is a failed step, never a lost rule output. */
async function runModel<T>(step: ModelStep<T>, rules: readonly RuleOutput[]): Promise<Result<T>> {
  try {
    return await step.run(rules);
  } catch (cause) {
    return err(aaError("INTERNAL_UNEXPECTED", "The model step failed unexpectedly", cause));
  }
}

/** Runs every rule, then the model step unless `rulesOnly`; the output records each engine. */
export async function runTask<T = never>(
  rules: readonly Rule[],
  input: RuleInput,
  options: TaskOptions<T> = {},
): Promise<Result<TaskRun<T>>> {
  const outputs = await runRules(rules, input);
  if (!outputs.ok) return outputs;
  const log: EngineLogRow[] = outputs.value.map((output) => ({
    step: `${output.ruleId} ${output.title}`,
    engine: output.engine,
    status: output.skippedFor === undefined ? "done" : "skipped",
    findings: output.findings.length,
    ...definedFields({ skippedFor: output.skippedFor }),
  }));
  const { model: step, rulesOnly = false } = options;
  let model: Result<T> | undefined;
  if (step !== undefined) {
    model = rulesOnly ? undefined : await runModel(step, outputs.value);
    const status: EngineStepStatus = model === undefined ? "skipped" : model.ok ? "done" : "failed";
    log.push({ step: step.step, engine: step.engine, status, findings: 0 });
  }
  const record = await engineRecordRule(log).run(input);
  if (!record.ok) return record;
  return ok({
    rules: outputs.value,
    ...(model === undefined ? {} : { model }),
    engineRecord: record.value,
  });
}
