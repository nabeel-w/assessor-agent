import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { AuditVerifyReport, IngestReport } from "@aa/core";
import type { ProgramDeps } from "#src/program.ts";
import { jsonErrorCode, newWorld } from "./engagement-support.ts";
import { evidencePack, fixturePack, storedEvidence } from "./ingest-support.ts";
import { SOURCE } from "./parse-fixtures.ts";
import { runAa } from "./run-aa.ts";

const NO_OCR_PACK: ProgramDeps["parseCommand"] = [
  process.execPath,
  join(import.meta.dir, "no-ocr-worker.ts"),
];
const GOLDEN = join(import.meta.dir, "fixtures", "ingest-pack.golden.json");
const fromSource = { parseCommand: SOURCE };
const report = (stdout: string) => IngestReport.parse(JSON.parse(stdout));

/** Entries in the engagement's audit log: an unlock records one, and a lock another. */
const auditEntries = async (world: Awaited<ReturnType<typeof newWorld>>, id: string) => {
  const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
  return AuditVerifyReport.parse(JSON.parse(verify.stdout)).entries;
};

describe("aa ingest", () => {
  test("takes the synthetic pack through the real sandbox to its golden chunks, then skips it", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init();
    const root = await evidencePack({ ...(await fixturePack()), ".hidden.txt": "skipped" });
    const args = ["ingest", root, "--engagement", id, "--from", "Synthetic ISSO", "--json"];

    const first = await world.run(args, fromSource);
    expect(first.code).toBe(0);
    expect(report(first.stdout)).toMatchObject({
      label: "P",
      complete: true,
      found: 10,
      stored: 10,
      unchanged: 0,
      skipped: { hidden: 1, symlink: 0, special: 0 },
      problems: [],
    });
    const stored = await storedEvidence(world, id);
    expect(stored).toEqual(await Bun.file(GOLDEN).json());

    const again = await world.run(args, fromSource);
    expect(report(again.stdout)).toMatchObject({ stored: 0, unchanged: 10, chunks: 0 });
    const verify = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verify.stdout)).status).not.toBe("tampered");
  }, 60_000);

  test("lists the files that gave no text, with their names quoted and escaped", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init();
    const png = (await fixturePack())["scans/sample.png"] as Uint8Array;
    const root = await evidencePack({
      "scan \u202Egnp.exe": png,
      "broken.pdf": "%PDF-1.7 synthetic and broken",
      "ok.txt": "Synthetic text",
    });
    const run = await world.run(["ingest", root, "--engagement", id], {
      parseCommand: NO_OCR_PACK,
    });
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(`Evidence ingested into engagement ${id}, labelled P.`);
    expect(run.stdout).toMatch(/stored +3 \(0\.0 MB, 1 chunk\)/);
    expect(run.stdout).toContain("2 files need a look:");
    expect(run.stdout).not.toContain("tried again");
    expect(run.stdout).toMatch(/no text \(parse_failed\) +"evidence\/broken\.pdf"/);
    expect(run.stdout).toMatch(/needs OCR +"evidence\/scan \\u\{202e\}gnp\.exe"/);
    expect(run.stdout).not.toContain("\u202E");
  }, 60_000);

  test("refuses a label above the engagement, an unknown label and a missing path", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init();
    const root = await evidencePack({ "a.txt": "Synthetic" });
    const entries = await auditEntries(world, id);
    const above = await world.run(["ingest", root, "--engagement", id, "--label", "S", "--json"]);
    expect(above.code).toBe(2);
    expect(jsonErrorCode(above)).toBe("SECURITY_REFUSED");
    const blank = await world.run(["ingest", root, "--engagement", id, "--from", " ", "--json"]);
    expect(blank.code).toBe(1);
    expect(jsonErrorCode(blank)).toBe("USER_INVALID_ARGUMENT");
    // Both were refused before the unlock: nothing was unlocked, so nothing was audited.
    expect(await auditEntries(world, id)).toBe(entries);
    // Commander refuses a label outside the list before anything runs (in a child: it exits).
    const unknown = await runAa(["ingest", root, "--engagement", id, "--label", "SECRET"]);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain("Allowed choices are NC, OS, P, S, TS");
    const missing = await world.run(["ingest", join(root, "nope"), "--engagement", id, "--json"]);
    expect(jsonErrorCode(missing)).toBe("USER_NOT_FOUND");
    // A missing path is refused before the unlock too.
    expect(await auditEntries(world, id)).toBe(entries);
    expect(await storedEvidence(world, id)).toEqual([]);
  });

  test("exits 1 when files were not stored, and the next run takes them", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init();
    const root = await evidencePack({ "a.txt": "Synthetic one" });
    // A parse worker that cannot start says nothing about the file: it is left for next time.
    const noWorker = { parseCommand: [join(root, "no-such-worker")] as [string] };
    const first = await world.run(["ingest", root, "--engagement", id], noWorker);
    expect(first.code).toBe(1);
    expect(first.stdout).toContain("1 file needs a look:");
    expect(first.stdout).toMatch(/not stored \(spawn_failed\) +"evidence\/a\.txt"/);
    expect(first.stdout).toContain("tried again when the same aa ingest runs again");
    const again = await world.run(["ingest", root, "--engagement", id, "--json"], fromSource);
    expect(again.code).toBe(0);
    expect(report(again.stdout)).toMatchObject({ complete: true, stored: 1, problems: [] });
  }, 60_000);
});
