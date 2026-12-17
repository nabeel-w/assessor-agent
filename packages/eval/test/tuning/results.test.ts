import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROPOSE_PROMPTS } from "@aa/agent";
import { TIER_DEFAULTS, TuningResult } from "@aa/core";
import { FIXTURES_DIR } from "#src/pack.ts";
import { choosePrompts, main } from "#src/tuning/cli.ts";

/**
 * P5-T6 acceptance: the recorded results justify the shipped defaults. The committed results file
 * picks exactly `TIER_DEFAULTS`; while it is a dry run, `bun run eval:tune` reproduces it, and every default stays provisional (a stand-in model justifies no named model).
 */

const EVAL_DIR = join(FIXTURES_DIR, "..");
const COMMITTED = join(EVAL_DIR, "tuning");
const LOCAL_TIERS = join(EVAL_DIR, "matrices", "local-tiers.json");

const dir = await mkdtemp(join(tmpdir(), "aa-eval-tune-test-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

const committed = TuningResult.parse(await Bun.file(join(COMMITTED, "results.json")).json());

async function run(argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    env: {},
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  });
  return { code, stdout: out.join(""), stderr: err.join("") };
}

describe("the committed tuning results", () => {
  test("pick exactly the shipped defaults, for every tier", () => {
    expect(committed.picks.map((pick) => pick.default)).toEqual([...TIER_DEFAULTS]);
  });

  test("a default names a model as recorded only when a real run picked it", () => {
    for (const choice of TIER_DEFAULTS) {
      if (choice.status === "provisional") expect(choice.recorded).toBeNull();
      else expect(committed.dryRun).toBe(false);
    }
  });

  test("cover every proposal prompt version the agent ships", () => {
    const tuned = new Set<string>(committed.cells.map((cell) => cell.prompt));
    expect([...tuned].sort()).toEqual(PROPOSE_PROMPTS.map((p) => p.version as string).sort());
  });

  test.if(committed.dryRun)(
    "are what a dry run of the local tiers writes",
    async () => {
      const out = join(dir, "dry");
      const result = await run(["--matrix", LOCAL_TIERS, "--out", out, "--dry-run"]);
      expect(result).toMatchObject({ code: 0, stderr: "" });
      expect((await readdir(out)).sort()).toEqual(["results.json", "results.md"]);
      // The committed JSON is laid out by the formatter, so it is compared as data.
      expect(await Bun.file(join(out, "results.json")).json()).toEqual(
        await Bun.file(join(COMMITTED, "results.json")).json(),
      );
      expect(await Bun.file(join(out, "results.md")).text()).toBe(
        await Bun.file(join(COMMITTED, "results.md")).text(),
      );
      expect(result.stdout).toBe(await Bun.file(join(COMMITTED, "results.md")).text());
      expect(result.stdout).toContain("**Dry run.**");
    },
    60_000,
  );
});

describe("eval:tune", () => {
  test("--prompts takes all, or shipped versions each named once", () => {
    expect(choosePrompts("all").ok).toBe(true);
    expect(choosePrompts("propose@1").ok).toBe(true);
    for (const text of ["propose@99", "propose@1,propose@1", "", "nonsense"]) {
      expect(choosePrompts(text).ok).toBe(false);
    }
  });

  test("bad options print the usage and exit 1, writing nothing", async () => {
    for (const argv of [
      ["--matrix", LOCAL_TIERS, "--out", join(dir, "bad"), "--prompts", "propose@99"],
      ["--matrix", LOCAL_TIERS, "--out", join(dir, "bad"), "--prompts"],
      ["--out", join(dir, "bad"), "--prompts=propose@1"],
      ["--matrix", LOCAL_TIERS, "--out", join(dir, "bad"), "--unknown"],
    ]) {
      const result = await run(argv);
      expect(result.code).toBe(1);
      expect(result.stderr).toStartWith("USER_INVALID_ARGUMENT: usage: bun run eval:tune");
    }
    expect(await Bun.file(join(dir, "bad", "results.json")).exists()).toBe(false);
  });

  test("a missing matrix file is reported as not found", async () => {
    const result = await run(["--matrix", join(dir, "none.json"), "--out", join(dir, "x")]);
    expect(result.code).toBe(1);
    expect(result.stderr).toStartWith("USER_NOT_FOUND");
  });
});
