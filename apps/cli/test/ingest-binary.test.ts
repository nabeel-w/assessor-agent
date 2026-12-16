import { beforeAll, describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { AuditVerifyReport, IngestReport, InitReport, MB, MiB } from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { filesWithCanary } from "./canary-scan.ts";
import { BINARY, buildBinary } from "./compiled-binary.ts";
import { NAME, PASSPHRASE, privateFile } from "./engagement-support.ts";
import { evidencePack, fixturePack, PACK_FILES } from "./ingest-support.ts";
import { childStarted, peakTreeRss } from "./process-tree-rss.ts";
import { runCommand } from "./run-aa.ts";

beforeAll(buildBinary, 120_000);

const POSIX = process.platform !== "win32";
/**
 * The 500-file memory budget run takes about a minute, so it runs only with AA_SLOW_TESTS=1: in
 * the CI workflow's manual run (ci.yml), not on every pull request (BUILD-SPEC Testing: the
 * memory budget is a nightly check). The Ctrl-C, kill and resume test below runs every time.
 */
const SLOW = process.env.AA_SLOW_TESTS === "1";
const CANARY = "CANARYINGESTBINARY52e1";

/** A data root of its own, an engagement made in it, and `aa` run as the compiled binary. */
async function binaryEngagement() {
  const dataRoot = await tempDataRoot();
  const env = {
    PATH: process.env.PATH,
    AA_DATA_DIR: dataRoot,
    AA_PASSPHRASE_FILE: await privateFile(dataRoot, `${PASSPHRASE}\n`),
  };
  const argv = (args: string[]) => [BINARY, ...args];
  const aa = (...args: string[]) => runCommand(argv(args), env);
  const spawn = (...args: string[]) =>
    Bun.spawn(argv(args), { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const init = await aa("init", "--name", NAME, "--class", "P", "--ism", "2026.12", "--json");
  const created = InitReport.parse(JSON.parse(init.stdout));
  const id = created.engagementId;
  const evidence = join(dataRoot, "engagements", id, "evidence");
  const verify = async () =>
    AuditVerifyReport.parse(
      JSON.parse(
        (
          await aa(
            "audit",
            "verify",
            "--engagement",
            id,
            "--public-key",
            created.auditPublicKey,
            "--json",
          )
        ).stdout,
      ),
    ).status;
  return { dataRoot, id, aa, spawn, evidence, verify };
}

/** Waits until the engagement holds at least `count` evidence copies: the run is under way. */
async function copiesAtLeast(evidence: string, count: number) {
  while ((await readdir(evidence)).length < count) await Bun.sleep(25);
}

const report = (stdout: string) => IngestReport.parse(JSON.parse(stdout));

describe("aa ingest in the compiled binary", () => {
  test("parses each file through its own aa __parse, stores it encrypted and skips it on a rerun", async () => {
    const { dataRoot, id, aa, evidence, verify } = await binaryEngagement();
    const root = await evidencePack({
      ...(await fixturePack()),
      "canary.txt": `Synthetic ${CANARY}`,
    });
    const first = await aa("ingest", root, "--engagement", id, "--json");
    expect(first.code).toBe(0);
    const files = Object.keys(PACK_FILES).length + 1;
    expect(report(first.stdout)).toMatchObject({ found: files, stored: files, problems: [] });
    expect(await readdir(evidence)).toHaveLength(files);
    expect(await filesWithCanary([dataRoot], 0, CANARY)).toEqual([]);

    const again = await aa("ingest", root, "--engagement", id);
    expect(again.code).toBe(0);
    expect(again.stdout).toContain(`unchanged   ${files} already stored`);
    expect(await verify()).toBe("intact");
  }, 120_000);
});

/**
 * The pack the budget is measured on (BUILD-SPEC P2-T6: 500 files under 600 MB in total): every
 * parse fixture many times over, small text files, two 25 MB text files whose text the parent
 * chunks, and one file over the 200 MB parse limit, which is copied as a stream.
 */
async function budgetPack(): Promise<string> {
  const fixtures = Object.values(await fixturePack());
  const files: Record<string, string | Uint8Array> = {};
  for (let i = 0; i < 497; i++) {
    const fixture = fixtures[i % fixtures.length] as Uint8Array;
    const name = Object.keys(PACK_FILES)[i % fixtures.length] ?? "";
    files[`batch-${String(i).padStart(3, "0")}/${name.split("/").pop()}`] =
      i % 3 === 0 ? `Synthetic note ${i}\n${"control evidence line\n".repeat(i * 4)}` : fixture;
  }
  const line = "Synthetic access review: account disabled within 24 hours of departure.\n";
  const big = line.repeat(Math.ceil((25 * MB) / line.length));
  files["large/register-a.txt"] = big;
  files["large/register-b.txt"] = `${big}\n`;
  const root = await evidencePack(files);
  const writer = Bun.file(join(root, "large", "disk-image.bin")).writer();
  const block = new Uint8Array(8 * MiB).fill(0x5a);
  for (let written = 0; written < 210 * MB; written += block.byteLength) writer.write(block);
  await writer.end();
  return root;
}

describe("aa ingest: Ctrl-C and a kill while a file is parsed, then resume", () => {
  test.if(POSIX)(
    "Ctrl-C kills aa __parse but records nothing as crashed; the next runs take every file",
    async () => {
      const { id, aa, spawn, evidence, verify } = await binaryEngagement();
      const line = "Synthetic access review: account disabled within 24 hours of departure.\n";
      const text = line.repeat(Math.ceil((15 * MB) / line.length));
      const files = { "a.txt": text, "b.txt": `${text}b`, "c.txt": `${text}c` };
      const root = await evidencePack(files);
      const args = ["ingest", root, "--engagement", id, "--json"];

      const stopped = spawn(...args);
      await childStarted(stopped.pid);
      stopped.kill("SIGINT");
      expect(await stopped.exited).toBe(1);
      const partial = report(await new Response(stopped.stdout).text());
      expect(partial).toMatchObject({ complete: false, problems: [] });
      expect(await readdir(evidence)).toHaveLength(partial.stored);

      const killed = spawn(...args);
      await childStarted(killed.pid);
      killed.kill("SIGKILL");
      await killed.exited;

      const resumed = await aa(...args);
      expect(resumed.code).toBe(0);
      const done = report(resumed.stdout);
      expect(done).toMatchObject({ complete: true, found: 3, problems: [] });
      expect(done.stored + done.unchanged).toBe(3);
      expect(done.unchanged).toBeGreaterThanOrEqual(partial.stored);
      expect(await readdir(evidence)).toHaveLength(3);
      expect(await verify()).toBe("intact");
    },
    120_000,
  );
});

describe("aa ingest: memory budget and resume", () => {
  test.if(POSIX && SLOW)(
    "500 files ingest under 600 MB in total, after a Ctrl-C and a kill mid-run",
    async () => {
      const { id, aa, spawn, evidence, verify } = await binaryEngagement();
      const root = await budgetPack();
      const args = ["ingest", root, "--engagement", id, "--json"];

      // Ctrl-C: the run stops, leaving the file in hand to the next run, and says so.
      const stopped = spawn(...args);
      await copiesAtLeast(evidence, 5);
      stopped.kill("SIGINT");
      expect(await stopped.exited).toBe(1);
      const partial = report(await new Response(stopped.stdout).text());
      expect(partial.complete).toBe(false);
      expect(partial.stored).toBeGreaterThan(0);
      expect(partial.problems.filter((problem) => problem.reason === "crashed")).toEqual([]);

      // A kill: whatever the file in hand left is swept by the next run.
      const killed = spawn(...args);
      await copiesAtLeast(evidence, partial.stored + 5);
      killed.kill("SIGKILL");
      await killed.exited;

      const resumed = spawn(...args);
      const peak = await peakTreeRss(resumed.pid, resumed.exited);
      expect(await resumed.exited).toBe(0);
      const done = report(await new Response(resumed.stdout).text());
      expect(done).toMatchObject({ complete: true, found: 500 });
      expect(done.stored + done.unchanged).toBe(500);
      expect(done.unchanged).toBeGreaterThanOrEqual(partial.stored);
      expect(done.problems).toEqual([
        { path: "evidence/large/disk-image.bin", status: "failed", reason: "input_too_large" },
      ]);
      expect(peak).toBeLessThan(600 * MB);
      expect(await readdir(evidence)).toHaveLength(500);

      const rerun = await aa(...args);
      expect(report(rerun.stdout)).toMatchObject({ found: 500, stored: 0, unchanged: 500 });
      expect(await verify()).toBe("intact");
    },
    300_000,
  );
});
