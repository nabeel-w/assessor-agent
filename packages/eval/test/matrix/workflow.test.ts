import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EvalMatrix } from "@aa/core";
import { FIXTURES_DIR } from "#src/pack.ts";

/**
 * The evaluation workflow's safety properties (owner decision on #110), checked statically: the
 * Gemini key is in the `runner` environment, the workflow starts only by hand or on a schedule,
 * reads the repo and nothing more, gives the key to one step only and pastes no input into a
 * script. The committed matrices parse as `EvalMatrix`.
 */

const REPO = join(FIXTURES_DIR, "..", "..", "..");
const MATRICES = join(FIXTURES_DIR, "..", "matrices");

interface Step {
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly env?: Record<string, string>;
}

const workflow = Bun.YAML.parse(
  await Bun.file(join(REPO, ".github/workflows/eval.yml")).text(),
) as {
  on: Record<string, unknown>;
  permissions: unknown;
  jobs: Record<string, { environment?: string; env?: Record<string, string>; steps: Step[] }>;
};
const jobs = Object.values(workflow.jobs);
const steps = jobs.flatMap((job) => job.steps);

describe("eval.yml", () => {
  test("starts only by hand or on a schedule, never from a pull request", () => {
    expect(Object.keys(workflow.on).sort()).toEqual(["schedule", "workflow_dispatch"]);
  });

  test("reads the repo only, in the runner environment", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const job of jobs) expect(job.environment).toBe("runner");
  });

  test("gives the key to the one step that calls the model, as GEMINI_API_KEY", () => {
    const keyed = steps.filter((step) => JSON.stringify(step).includes("secrets."));
    expect(keyed).toHaveLength(1);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a GitHub expression, not a template
    expect(keyed[0]?.env).toEqual({ GEMINI_API_KEY: "${{ secrets.GEMINI_API_KEY }}" });
    expect(keyed[0]?.run).not.toContain("--dry-run");
    expect(JSON.stringify(jobs.map((job) => job.env))).not.toContain("secrets.");
  });

  test("runs the matrix or the tuning loop, as the dispatch's choice says, dry first", () => {
    const dispatch = workflow.on.workflow_dispatch as { inputs: Record<string, unknown> };
    expect(dispatch.inputs.kind).toMatchObject({ type: "choice", options: ["matrix", "tune"] });
    const runs = steps.flatMap((step) => (step.run?.includes("eval:") ? [step.run] : []));
    expect(runs).toHaveLength(2);
    for (const run of runs) expect(run).toStartWith('bun run "eval:$KIND" ');
    expect(runs[0]).toContain("--dry-run");
  });

  test("pastes no expression into a script and uses the Node 24 action majors", () => {
    for (const step of steps) expect(step.run ?? "").not.toContain("${{");
    const uses = steps.flatMap((step) => (step.uses === undefined ? [] : [step.uses]));
    expect(uses.sort()).toEqual([
      "actions/cache@v6",
      "actions/checkout@v7",
      "actions/upload-artifact@v7",
      "oven-sh/setup-bun@v2",
    ]);
  });
});

test("the committed matrices parse, and the Gemini one allows only its hosted entry", async () => {
  for (const name of ["gemini.json", "local-tiers.json"]) {
    EvalMatrix.parse(await Bun.file(join(MATRICES, name)).json());
  }
  const gemini = EvalMatrix.parse(await Bun.file(join(MATRICES, "gemini.json")).json());
  expect(gemini.allowHosted).toBe(true);
  expect(
    gemini.entries.map((e) => [e.tier, e.chat.provider, JSON.stringify(e.chat.apiKey)]),
  ).toEqual([["hosted", "gemini", JSON.stringify({ from: "env", variable: "GEMINI_API_KEY" })]]);
});
