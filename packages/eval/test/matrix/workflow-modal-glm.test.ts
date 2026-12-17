import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { EvalMatrix } from "@aa/core";
import { FIXTURES_DIR } from "#src/pack.ts";

/**
 * The GLM-5.4 evaluation workflow's safety properties, checked statically as eval.yml's are: the
 * Modal token is in the `runner` environment, the workflow starts only by hand (the endpoint
 * bills per token), reads the repo and nothing more, gives the token to one step only, reads the
 * endpoint's URL from a secret and masks it, and pastes no input into a script. Its matrix is one hosted `openai-compatible` entry keyed by
 * MODAL_PROXY_TOKEN.
 */

const REPO = join(FIXTURES_DIR, "..", "..", "..");
const MATRICES = join(FIXTURES_DIR, "..", "matrices");

interface Step {
  readonly uses?: string;
  readonly run?: string;
  readonly env?: Record<string, string>;
}

const workflow = Bun.YAML.parse(
  await Bun.file(join(REPO, ".github/workflows/eval-modal-glm.yml")).text(),
) as {
  on: Record<string, unknown>;
  permissions: unknown;
  jobs: Record<string, { environment?: string; env?: Record<string, string>; steps: Step[] }>;
};
const jobs = Object.values(workflow.jobs);
const steps = jobs.flatMap((job) => job.steps);

describe("eval-modal-glm.yml", () => {
  test("starts only by hand, never from a pull request or on a schedule", () => {
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
  });

  test("reads the repo only, in the runner environment", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const job of jobs) expect(job.environment).toBe("runner");
  });

  test("gives the Modal token to the one step that calls the model, as MODAL_PROXY_TOKEN", () => {
    const keyed = steps.filter((step) => JSON.stringify(step).includes("secrets.MODAL_TOKEN_"));
    expect(keyed).toHaveLength(1);
    expect(keyed[0]?.env).toEqual({
      // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub expressions, not a template
      MODAL_PROXY_TOKEN: "${{ secrets.MODAL_TOKEN_ID }}.${{ secrets.MODAL_TOKEN_SECRET }}",
    });
    expect(keyed[0]?.run).not.toContain("--dry-run");
    expect(JSON.stringify(jobs.map((job) => job.env))).not.toContain("secrets.");
  });

  test("reads the endpoint from a runner secret and masks it before any use", () => {
    const named = steps.filter((step) => JSON.stringify(step).includes("MODAL_GLM_BASE_URL"));
    expect(named).toHaveLength(1);
    expect(named[0]?.env).toEqual({
      // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub expressions, not a template
      BASE_URL_INPUT: "${{ inputs.base_url }}",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub expressions, not a template
      BASE_URL_SECRET: "${{ secrets.MODAL_GLM_BASE_URL }}",
    });
    const run = named[0]?.run ?? "";
    expect(run.indexOf("::add-mask::$base")).toBeGreaterThan(-1);
    expect(run.indexOf("::add-mask::$base")).toBeLessThan(run.indexOf("jq "));
    const secretSteps = steps.filter((step) => JSON.stringify(step).includes("secrets."));
    expect(secretSteps).toHaveLength(2);
  });

  test("runs dry first, then the matrix or tuning loop the dispatch names", () => {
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

test("the GLM-5.4 matrix is one hosted openai-compatible entry keyed by MODAL_PROXY_TOKEN", async () => {
  const matrix = EvalMatrix.parse(await Bun.file(join(MATRICES, "modal-glm.json")).json());
  expect(matrix.allowHosted).toBe(true);
  expect(
    matrix.entries.map((e) => [e.tier, e.chat.provider, JSON.stringify(e.chat.apiKey)]),
  ).toEqual([
    ["hosted", "openai-compatible", JSON.stringify({ from: "env", variable: "MODAL_PROXY_TOKEN" })],
  ]);
});
