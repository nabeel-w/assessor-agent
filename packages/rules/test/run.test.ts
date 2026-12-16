import { describe, expect, test } from "bun:test";
import { aaError, err, ok, promptVersion, type Result } from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import { unwrap } from "@aa/store/testing";
import { defineRule, type RuleOutput } from "#src/rule.ts";
import { evidenceRegister } from "#src/rules/evidence-register.ts";
import { type ModelStep, runRules, runTask } from "#src/run.ts";
import { document, inputOf } from "./support.ts";

const INPUT = inputOf(document("a.txt", ["Status: DRAFT"]));
const ENGINE = {
  kind: "model",
  model: "stub",
  promptVersion: unwrap(promptVersion("gaps@1")),
} as const;

/** A model step that records what it was given, and answers `reply` (or throws, with the stub). */
function step(reply: () => Promise<Result<string>>) {
  const seen: (readonly RuleOutput[])[] = [];
  const model: ModelStep<string> = {
    step: "Gap proposals",
    engine: ENGINE,
    run: (rules) => {
      seen.push(rules);
      return reply();
    },
  };
  return { model, seen };
}

const failingRule = defineRule({
  id: "FR-41",
  version: 1,
  title: "Failing",
  kinds: [],
  columns: [],
  evaluate: () => err(aaError("USER_INVALID_ARGUMENT", "synthetic failure")),
});

describe("runTask (FR-50)", () => {
  test("runs every rule with the model client stubbed to throw, when rules-only", async () => {
    const llm = throwingLlm();
    const { model } = step(async () => ok(String(await llm.chat({ messages: [] }))));
    const run = unwrap(await runTask([evidenceRegister], INPUT, { model, rulesOnly: true }));
    expect(llm.calls()).toBe(0);
    expect(run.model).toBeUndefined();
    expect(run.rules[0]?.findings.map((f) => f.kind)).toEqual(["draft"]);
    expect(run.engineRecord.rows.map((row) => [row.step, row.engine.kind, row.status])).toEqual([
      ["FR-40 Evidence register", "rules", "done"],
      ["Gap proposals", "model", "skipped"],
    ]);
  });

  test("the model step gets the finished rule outputs", async () => {
    const { model, seen } = step(async () => ok("proposal"));
    const run = unwrap(await runTask([evidenceRegister], INPUT, { model }));
    expect(seen).toEqual([run.rules]);
    expect(run.model).toEqual(ok("proposal"));
    expect(run.engineRecord.rows.at(-1)).toEqual({
      step: "Gap proposals",
      engine: ENGINE,
      status: "done",
      findings: 0,
    });
  });

  test("a model step that throws or fails is recorded as failed; the rules stand", async () => {
    const llm = throwingLlm();
    for (const reply of [
      async () => ok(String(await llm.chat({ messages: [] }))),
      async () => err(aaError("INTERNAL_MODEL_UNAVAILABLE", "synthetic")),
    ]) {
      const run = unwrap(await runTask([evidenceRegister], INPUT, step(reply)));
      expect(run.model?.ok).toBe(false);
      expect(run.engineRecord.rows.at(-1)?.status).toBe("failed");
      expect(run.rules).toHaveLength(1);
    }
    expect(llm.calls()).toBe(1);
  });

  test("with no model step, the engine record lists only the rules", async () => {
    const run = unwrap(await runTask([evidenceRegister], INPUT));
    expect(run.engineRecord.engine).toEqual({ kind: "rules", ruleId: "FR-50", version: 1 });
    expect(run.engineRecord.rows).toEqual([
      {
        step: "FR-40 Evidence register",
        engine: evidenceRegister.engine,
        status: "done",
        findings: 1,
      },
    ]);
  });

  test("a failing rule fails the run, before any model step", async () => {
    const { model, seen } = step(async () => ok("proposal"));
    const run = await runTask([evidenceRegister, failingRule], INPUT, { model });
    expect(run.ok ? undefined : run.error.code).toBe("USER_INVALID_ARGUMENT");
    expect(seen).toEqual([]);
    expect((await runRules([failingRule], INPUT)).ok).toBe(false);
  });
});
