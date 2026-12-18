import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EvalReport, MatrixResult, ModelEndpoint } from "@aa/core";
import { type MockModelServer, mockModelServer, status } from "@aa/llm/testing";
import { main } from "#src/matrix/cli.ts";
import { FIXTURES_DIR } from "#src/pack.ts";
import { always, citingFirstSpan, entry, GEMINI, matrixOf, scriptedModel } from "./support.ts";

/** `bun run eval:matrix`: one command runs the matrix and writes the comparison table (P4-T3). */

const dir = await mkdtemp(join(tmpdir(), "aa-eval-cli-test-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

let server: MockModelServer;
afterEach(() => server?.stop());

/** Runs the command with `env`, capturing what it prints. */
async function run(argv: string[], env: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    env,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  });
  return { code, stdout: out.join(""), stderr: err.join("") };
}

async function writeMatrix(name: string, matrix: unknown): Promise<string> {
  const path = join(dir, name);
  await Bun.write(path, JSON.stringify(matrix));
  return path;
}

describe("eval:matrix", () => {
  test("a dry run of the committed Gemini matrix writes each run, report and the comparison table", async () => {
    const matrix = join(FIXTURES_DIR, "..", "matrices", "gemini.json");
    const out = join(dir, "dry");
    const result = await run(["--matrix", matrix, "--out", out, "--dry-run"]);
    expect(result).toMatchObject({ code: 0, stderr: "" });
    expect(result.stdout).toContain("| Tier | hosted |");
    expect((await readdir(out)).sort()).toEqual([
      "gemini.report.json",
      "gemini.report.md",
      "gemini.run.json",
      "matrix.json",
      "matrix.md",
    ]);
    expect(await Bun.file(join(out, "matrix.md")).text()).toBe(result.stdout);
    MatrixResult.parse(await Bun.file(join(out, "matrix.json")).json());
    EvalReport.parse(await Bun.file(join(out, "gemini.report.json")).json());
  });

  test("the API key is sent to the endpoint but never printed or written", async () => {
    server = mockModelServer();
    always(
      server,
      scriptedModel(({ evidence }) => citingFirstSpan(evidence)),
    );
    const key = "sk-synthetic-matrix-key-0123456789";
    const endpoint = ModelEndpoint.parse({
      provider: "openai-compatible",
      baseUrl: server.baseUrl,
      model: "synthetic-model",
      apiKey: { from: "env", variable: "SYNTHETIC_EVAL_KEY" },
    });
    const matrix = await writeMatrix("keyed.json", matrixOf(false, entry("keyed", endpoint)));
    const out = join(dir, "keyed");
    const result = await run(
      ["--matrix", matrix, "--out", out, "--controls", "ISM-0041,ISM-0123"],
      {
        SYNTHETIC_EVAL_KEY: key,
      },
    );
    expect(result.code).toBe(0);
    expect(server.requests[0]?.headers.authorization).toBe(`Bearer ${key}`);
    expect(result.stdout + result.stderr).not.toContain(key);
    for (const name of await readdir(out)) {
      expect(await Bun.file(join(out, name)).text()).not.toContain(key);
    }
  });

  test("a run whose every model call failed prints each reason and exits with that error", async () => {
    server = mockModelServer();
    always(server, status(401));
    const key = "sk-synthetic-refused-key-0123456789";
    const endpoint = ModelEndpoint.parse({
      provider: "openai-compatible",
      baseUrl: server.baseUrl,
      model: "synthetic-model",
      apiKey: { from: "env", variable: "SYNTHETIC_EVAL_KEY" },
    });
    const matrix = await writeMatrix("refused.json", matrixOf(false, entry("refused", endpoint)));
    const out = join(dir, "refused");
    const argv = ["--matrix", matrix, "--out", out, "--controls", "ISM-0041,ISM-0123"];
    const result = await run(argv, { SYNTHETIC_EVAL_KEY: key });
    const reason = "The model provider refused the API key (HTTP 401)";
    expect(result.code).toBe(1);
    expect(result.stdout).toContain(`- refused, ISM-0041: USER_INVALID_ARGUMENT: ${reason}`);
    expect(result.stdout).toContain(`- refused, ISM-0123: USER_INVALID_ARGUMENT: ${reason}`);
    expect(result.stderr).toStartWith("USER_INVALID_ARGUMENT: Every control failed for refused;");
    expect(result.stdout + result.stderr).not.toContain(key);
    expect(result.stdout + result.stderr).not.toContain(server.baseUrl);
    const written = await Bun.file(join(out, "refused.run.json")).json();
    expect(written.controls[0].failure).toEqual({
      code: "USER_INVALID_ARGUMENT",
      message: expect.stringContaining(reason),
    });
  });

  test("a pack other than the bundled one is refused with exit code 2", async () => {
    const matrix = await writeMatrix("pack.json", matrixOf(true, entry("gemini", GEMINI)));
    const result = await run([
      "--matrix",
      matrix,
      "--out",
      join(dir, "x"),
      "--pack",
      dir,
      "--dry-run",
    ]);
    expect(result.code).toBe(2);
    expect(result.stderr).toStartWith("SECURITY_REFUSED: ");
  });

  test("bad arguments and a bad matrix exit 1 with nothing written", async () => {
    const bad = await writeMatrix("bad.json", { formatVersion: 1, entries: [] });
    const out = join(dir, "never");
    for (const argv of [
      [],
      ["--matrix", bad],
      ["--matrix", bad, "--out", out, "--controls", "ISM-41"],
      ["--matrix", bad, "--out", out, "--unknown"],
      ["--matrix", bad, "--out", out],
      ["--matrix", join(dir, "missing.json"), "--out", out],
    ]) {
      const result = await run(argv);
      expect(result.code).toBe(1);
      expect(result.stderr).toStartWith("USER_");
    }
    expect(await Bun.file(out).exists()).toBe(false);
  });
});
