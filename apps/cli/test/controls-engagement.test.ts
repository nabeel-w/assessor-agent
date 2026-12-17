import { describe, expect, test } from "bun:test";
import { fixtureAssets } from "@aa/controls/testing";
import { IsmReleaseDiff, ScopeListJson } from "@aa/core";
import { scanForCanaries } from "@aa/store/testing";
import { auditTrail, jsonErrorCode, newWorld } from "./engagement-support.ts";
import { runAa, runProgram } from "./run-aa.ts";

const fixtures = { assets: fixtureAssets("2000.01", "2000.06") };
const GOLDEN = {
  from: "2000.01",
  to: "2000.06",
  added: ["ISM-9009"],
  removed: [],
  revised: [{ ismId: "ISM-9002", fromRevision: 2, toRevision: 3, statementChanged: false }],
};

describe("aa controls diff between two bundled releases (FR-3)", () => {
  test("--from alone reports up to the newest release, as JSON", async () => {
    const run = await runProgram(fixtures, ["controls", "diff", "--from", "2000.01", "--json"]);
    expect(run.code).toBe(0);
    expect(IsmReleaseDiff.parse(JSON.parse(run.stdout))).toEqual(GOLDEN);
  });

  test("as text, one line per changed control", async () => {
    const args = ["controls", "diff", "--from", "2000.01", "--to", "2000.06"];
    const run = await runProgram(fixtures, args);
    expect(run.stdout).toBe(
      [
        "ISM 2000.01 to 2000.06: 1 added, 0 removed, 1 revised",
        "  added    ISM-9009",
        "  revised  ISM-9002  rev 2 to 3",
        "",
      ].join("\n"),
    );
  });

  test("with neither --from nor --engagement, it says what to give", async () => {
    const run = await runProgram(fixtures, ["controls", "diff", "--json"]);
    expect([run.code, jsonErrorCode(run)]).toEqual([1, "USER_INVALID_ARGUMENT"]);
  });

  test("--from and --engagement together are a usage error", async () => {
    const id = "0190f5c4-0000-7000-8000-000000000000";
    const run = await runAa(["controls", "diff", "--from", "2026.06", "--engagement", id]);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("cannot be used with option '--engagement");
  });
});

describe("aa controls diff --engagement: the change report on a newer release (FR-3)", () => {
  test("is shown and audited, and the engagement stays pinned", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init("--ism", "2000.01");
    const report = await world.run(["controls", "diff", "--engagement", id, "--json"]);
    expect(report.code).toBe(0);
    expect(IsmReleaseDiff.parse(JSON.parse(report.stdout))).toEqual(GOLDEN);
    const text = await world.run(["controls", "diff", "--engagement", id]);
    expect(text.stdout).toContain(
      "The engagement stays pinned to ISM 2000.01; this report is in its audit log.",
    );
    const reports = (await auditTrail(world, id)).filter((e) => e.action === "ism.change_report");
    expect(reports.map((entry) => [entry.actor, entry.payload])).toEqual([
      ["assessor", { from: "2000.01", to: "2000.06", added: 1, removed: 0, revised: 1 }],
      ["assessor", { from: "2000.01", to: "2000.06", added: 1, removed: 0, revised: 1 }],
    ]);
    const listed = await world.run(["controls", "scope", "list", "--engagement", id, "--json"]);
    expect(ScopeListJson.parse(JSON.parse(listed.stdout)).ismVersion).toBe("2000.01");
  });

  test("a release this build lacks is refused and nothing is reported", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init("--ism", "2000.01");
    const args = ["controls", "diff", "--engagement", id, "--to", "2001.01", "--json"];
    const run = await world.run(args);
    expect([run.code, jsonErrorCode(run)]).toEqual([1, "USER_NOT_FOUND"]);
    const actions = (await auditTrail(world, id)).map((entry) => entry.action);
    expect(actions).not.toContain("ism.change_report");
  });
});

describe("aa controls scope (FR-4)", () => {
  const OUT = "Synthetic: no wireless networks inside the boundary CANARY-scope-77c1";
  const BACK_IN = "Synthetic: a wireless network was found at the site visit";

  test("marks a control out and back in, with reasons stored encrypted and each change audited", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init("--ism", "2000.01");
    const set = (scope: string, reason: string) =>
      world.run([
        "controls",
        "scope",
        "set",
        "ism-9001",
        scope,
        "--reason",
        reason,
        "--engagement",
        id,
        "--json",
      ]);
    const out = await set("out", OUT);
    expect(out.code).toBe(0);
    expect(ScopeListJson.parse(JSON.parse(out.stdout))).toEqual({
      ismVersion: "2000.01",
      classification: "P",
      marks: [{ ismId: "ISM-9001", inScope: false, reason: OUT }],
    });
    expect((await set("in", BACK_IN)).code).toBe(0);
    const listed = await world.run(["controls", "scope", "list", "--engagement", id]);
    expect(listed.stdout).toBe(
      `ISM 2000.01, classification P: 1 controls marked\n  ISM-9001  in   ${BACK_IN}\n`,
    );
    const marks = (await auditTrail(world, id)).filter((e) => e.action === "control.scope_marked");
    expect(marks.map((entry) => entry.payload)).toMatchObject([
      { ismId: "ISM-9001", inScope: false },
      { ismId: "ISM-9001", inScope: true },
    ]);
    expect((await scanForCanaries(world.dataRoot, ["CANARY-scope-77c1"])).hits).toEqual([]);
  });

  test("a control outside the engagement's baseline is refused, and nothing is audited", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init("--ism", "2000.01");
    const args = ["controls", "scope", "set", "ISM-9006", "out", "--reason", OUT];
    const run = await world.run([...args, "--engagement", id, "--json"]);
    expect([run.code, jsonErrorCode(run)]).toEqual([1, "USER_NOT_FOUND"]);
    const actions = (await auditTrail(world, id)).map((entry) => entry.action);
    expect(actions).not.toContain("control.scope_marked");
  });

  test("a reason is required, on one line", async () => {
    const id = "0190f5c4-0000-7000-8000-000000000000";
    const base = ["controls", "scope", "set", "ISM-9001", "out", "--engagement", id];
    expect((await runAa(base)).stderr).toContain("--reason");
    const twoLines = await runAa([...base, "--reason", "first line\nsecond line"]);
    expect([twoLines.code, twoLines.stderr.includes("expected one line")]).toEqual([1, true]);
  });
});
