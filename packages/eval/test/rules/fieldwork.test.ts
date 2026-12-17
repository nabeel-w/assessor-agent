import { beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { unwrap } from "@aa/audit/testing";
import type { EvalLabels } from "@aa/core";
import { throwingLlm } from "@aa/core/testing";
import {
  interviewPacks,
  justificationWording,
  type RuleOutput,
  rfiLog,
  runTask,
  toMarkdown,
  toXlsx,
} from "@aa/rules";
import { readXlsx } from "hucre";
import { readLabels } from "#src/index.ts";
import { LABELS_DIR } from "../support/pack/fixtures.ts";
import { fieldworkInput } from "./fieldwork-input.ts";
import { modelStep } from "./model-step.ts";

/**
 * FR-45 to FR-47 golden test. The pack's labels do not cover these rules (they are built from
 * other rules' output), so their input is synthetic fieldwork derived from the labels
 * (`fieldwork-input.ts`); the golden file is their Markdown view. Run with UPDATE_GOLDEN=1 to
 * rewrite it after a deliberate change.
 */

const GOLDEN = join(import.meta.dir, "golden", "fieldwork.md");
const FIELDWORK = [rfiLog, interviewPacks, justificationWording];

let labels: EvalLabels;
let outputs: RuleOutput[];
let llm: ReturnType<typeof throwingLlm>;

beforeAll(async () => {
  labels = unwrap(await readLabels(LABELS_DIR));
  llm = throwingLlm();
  const input = fieldworkInput(labels);
  const run = unwrap(await runTask(FIELDWORK, input, { model: modelStep(llm), rulesOnly: true }));
  outputs = [...run.rules, run.engineRecord];
});

describe("FR-45 to FR-47 on the pack's synthetic fieldwork", () => {
  test("the Markdown view matches its golden file", async () => {
    const markdown = toMarkdown(outputs);
    if (process.env.UPDATE_GOLDEN === "1") await Bun.write(GOLDEN, markdown);
    expect(markdown).toBe(await Bun.file(GOLDEN).text());
  });

  test("they ran rules-only: the stubbed client was never asked, its step recorded as skipped", () => {
    expect(llm.calls()).toBe(0);
    expect(outputs.at(-1)?.rows.at(-1)).toMatchObject({ step: "Gap proposals", status: "skipped" });
    expect(outputs.map((output) => output.engine)).toEqual([
      { kind: "rules", ruleId: "FR-45", version: 1 },
      { kind: "rules", ruleId: "FR-46", version: 1 },
      { kind: "rules", ruleId: "FR-47", version: 1 },
      { kind: "rules", ruleId: "FR-50", version: 1 },
    ]);
  });

  test("every labelled gap and unseen control has one numbered request", () => {
    const [log] = outputs as [RuleOutput];
    const gaps = labels.findings.filter((finding) =>
      ["missing-document", "not-covered", "reference-missing", "reference-unsupported"].includes(
        finding.kind,
      ),
    );
    const unseen = labels.controls.filter((control) => control.outcome === "No visibility");
    expect(log.rows).toHaveLength(gaps.length + unseen.length);
    expect(log.findings.length).toBe(log.rows.length - 2);
  });

  test("the XLSX view has the chase list in Findings and a sheet per output", async () => {
    const book = await readXlsx(unwrap(await toXlsx(outputs)));
    expect(book.sheets.map((sheet) => sheet.name)).toEqual([
      "Findings",
      "FR-45 RFI log",
      "FR-46 Interview packs",
      "FR-47 Justification wording",
      "FR-50 Engine record",
    ]);
    const findings = outputs.flatMap((output) => output.findings);
    expect(book.sheets[0]?.rows).toHaveLength(1 + findings.length);
  });
});
