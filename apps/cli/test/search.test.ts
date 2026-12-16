import { describe, expect, test } from "bun:test";
import { AuditVerifyReport, SearchReport } from "@aa/core";
import { scanForCanaries } from "@aa/store/testing";
import { jsonErrorCode, newWorld } from "./engagement-support.ts";
import { evidencePack } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { runAa } from "./run-aa.ts";

/** Synthetic evidence only (guardrail 6); the canary must never reach the disk in clear. */
const CANARY = "Canaryp3t1searchword";
const PACK = {
  "policies/patching.md": "# Patching\n\nApplications are patched within two weeks (ISM-1690).\n",
  "policies/mfa.txt": `Multi-factor authentication (MFA) protects privileged accounts, see ISM-1173.\nThe ${CANARY} applies.\n`,
  "registers/tls.csv": "Service,Protocol\nPortal,TLS 1.3\n",
};
const fromSource = { parseCommand: SOURCE };
const report = (stdout: string) => SearchReport.parse(JSON.parse(stdout));

async function ingestedWorld() {
  const world = await newWorld();
  const { engagementId: id } = await world.init();
  const root = await evidencePack(PACK);
  const ingest = await world.run(["ingest", root, "--engagement", id, "--json"], fromSource);
  expect(ingest.code).toBe(0);
  const search = (...args: string[]) => world.run(["search", ...args, "--engagement", id]);
  return { world, id, search };
}

describe("aa search", () => {
  test("finds ISM ids, acronyms and phrases in ingested evidence, with citations", async () => {
    const { world, id, search } = await ingestedWorld();
    const ism = report((await search("ISM-1173", "--json")).stdout);
    expect(ism).toMatchObject({ engagementId: id, mode: "keyword", backend: "fts5", match: "all" });
    // `aa ingest` indexed every chunk, so the search had none left to index.
    expect(ism.indexed).toBe(0);
    expect(ism.hits.map((hit) => hit.path)).toEqual(["evidence/policies/mfa.txt"]);
    expect(ism.hits[0]?.excerpt).toContain("see ISM-1173.");
    expect(ism.hits[0]?.spans).toHaveLength(1);

    const phrase = report((await search('"multi factor"', "MFA", "--json")).stdout);
    expect(phrase.hits.map((hit) => hit.path)).toEqual(["evidence/policies/mfa.txt"]);
    const tls = report((await search("tls", "1.3", "--json")).stdout);
    expect(tls.hits.map((hit) => hit.path)).toEqual(["evidence/registers/tls.csv"]);
    expect(report((await search('"weeks two"', "--json")).stdout).hits).toEqual([]);
    const any = report((await search("tls", "ism-1690", "--any", "--json")).stdout);
    expect(any.hits.map((hit) => hit.path).sort()).toEqual([
      "evidence/policies/patching.md",
      "evidence/registers/tls.csv",
    ]);
    const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verify.stdout)).status).not.toBe("tampered");
    const scan = await scanForCanaries(world.dataRoot, [CANARY, CANARY.toLowerCase()]);
    expect(scan.hits).toEqual([]);
  }, 60_000);

  test("prints hits as text, and says it ran the keyword leg alone", async () => {
    const { id, search } = await ingestedWorld();
    const run = await search("ISM-1690", "--limit", "5");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(`1 hit in engagement ${id} (keyword search only`);
    expect(run.stdout).toMatch(/1\. "evidence\/policies\/patching\.md", lines? \d/);
    expect(run.stdout).toContain("(ISM-1690)");
    const none = await search("nothing-like-this");
    expect(none.stdout).toContain("No hits in engagement");
  }, 60_000);

  test("refuses an empty query before unlocking, and a bad limit", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init();
    const before = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    const entries = AuditVerifyReport.parse(JSON.parse(before.stdout)).entries;
    const empty = await world.run(["search", "...", "--engagement", id, "--json"]);
    expect(empty.code).toBe(1);
    expect(jsonErrorCode(empty)).toBe("USER_INVALID_ARGUMENT");
    const after = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    // Refused before the unlock: nothing was unlocked, so nothing was audited.
    expect(AuditVerifyReport.parse(JSON.parse(after.stdout)).entries).toBe(entries);
    // Commander refuses a bad limit before anything runs (in a child: it exits).
    const limit = await runAa(["search", "mfa", "--engagement", id, "--limit", "0"]);
    expect(limit.code).toBe(1);
    expect(limit.stderr).toContain("expected a whole number from 1 to 100");
  });
});
