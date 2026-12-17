import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  AuditExportReport,
  AuditVerifyReport,
  memoryKeyStore,
  SealReport,
  SealVerifyReport,
} from "@aa/core";
import { unwrap } from "@aa/store/testing";
import { renderSealVerifyText } from "#src/audit/seal-render.ts";
import { auditTrail, jsonErrorCode, newWorld, withOpened } from "./engagement-support.ts";
import { runProgram } from "./run-aa.ts";

/** One engagement with a synthetic export, sealed with `aa seal` into `<data root>/pack`. */
const world = await newWorld();
const created = await world.init();
const id = created.engagementId;
await withOpened(world, id, async ({ store }) =>
  unwrap(await store.writeExport("controls-matrix.xlsx", Buffer.from("synthetic matrix bytes"))),
);
const pack = join(world.dataRoot, "pack");
const sealed = await world.run(["seal", "--engagement", id, "--out", pack, "--json"]);
const key = created.auditPublicKey;

/** `aa seal verify`, which takes no `--data-dir`: it reads only the pack and the keychain. */
const verifyPack = (folder: string, args: string[], keyStore = world.keyStore) =>
  runProgram({ keyStore, env: world.env }, ["seal", "verify", folder, ...args]);
const verify = (...args: string[]) => verifyPack(pack, args);

describe("aa seal and aa seal verify (end to end, in process)", () => {
  test("seals the engagement into a new pack and reports what it holds", () => {
    expect(sealed.code).toBe(0);
    expect(SealReport.parse(JSON.parse(sealed.stdout))).toMatchObject({
      engagementId: id,
      evidence: 0,
      exports: 1,
      publicKeyFingerprint: created.auditKeyFingerprint,
    });
  });

  test("the pack verifies against the key given and exits 0", async () => {
    const { code, stdout } = await verify("--public-key", key, "--json");
    expect(code).toBe(0);
    expect(SealVerifyReport.parse(JSON.parse(stdout))).toMatchObject({
      status: "intact",
      engagementId: id,
      files: 2,
      pinned: true,
      problem: null,
    });
  });

  test("with no key given, the key aa init pinned in the keychain is used", async () => {
    const { code, stdout } = await verify();
    expect(code).toBe(0);
    expect(stdout).toContain(`Sealed pack of engagement ${id}: intact\n`);
  });

  test("with no key given or pinned, the pack is only consistent and exits 1", async () => {
    const { code, stdout } = await verifyPack(pack, [], memoryKeyStore({ available: false }));
    expect(code).toBe(1);
    expect(stdout).toContain("consistent, but NOT verified");
    expect(stdout).toContain("Pass --public-key from a trusted copy");
  });

  test("the seal is in the trail, after the head the pack ends at", async () => {
    const trail = await auditTrail(world, id);
    const entry = trail.find((each) => each.action === "engagement.sealed");
    const report = SealReport.parse(JSON.parse(sealed.stdout));
    expect(entry?.payload).toEqual({
      evidence: 0,
      files: 2,
      auditEntries: report.auditEntries,
      manifestSha256: report.manifestSha256,
    });
    expect(entry?.seq).toBe(report.auditEntries);
  });

  test("a changed file is tampered and exits 2", async () => {
    const copy = join(world.dataRoot, "pack-copy");
    await world.run(["seal", "--engagement", id, "--out", copy]);
    await Bun.write(join(copy, "exports", "controls-matrix.xlsx"), "forged");
    const { code, stdout } = await verifyPack(copy, ["--public-key", key]);
    expect(code).toBe(2);
    expect(stdout).toContain(": TAMPERED");
    expect(stdout).toContain("a file is not as the manifest lists it (changed)");
    await rm(copy, { recursive: true });
  });

  test("an --out that is already there is refused with exit 1", async () => {
    const again = await world.run(["seal", "--engagement", id, "--out", pack, "--json"]);
    expect(again.code).toBe(1);
    expect(jsonErrorCode(again)).toBe("USER_CONFLICT");
  });

  test("a bad --public-key is a usage error", async () => {
    const { code, stdout } = await verify("--public-key", "not-a-key", "--json");
    expect(code).toBe(1);
    expect(jsonErrorCode({ code, stdout, stderr: "" })).toBe("USER_INVALID_ARGUMENT");
  });

  test("the text of a pack whose manifest is gone names no engagement", () => {
    const text = renderSealVerifyText({
      status: "tampered",
      engagementId: null,
      sealedAt: null,
      files: 0,
      evidence: 0,
      auditEntries: null,
      publicKeyFingerprint: null,
      pinned: false,
      problem: { kind: "manifest_missing", path: null },
    });
    expect(text).toBe(
      "Sealed pack: TAMPERED\n  problem     the signed manifest (manifest.json) is missing\n",
    );
  });
});

describe("aa audit export (end to end, in process)", () => {
  test("writes the trail to a new file and records it; the log still verifies", async () => {
    const out = join(world.dataRoot, "trail.jsonl");
    const { code, stdout } = await world.run([
      "audit",
      "export",
      "--engagement",
      id,
      "--out",
      out,
      "--json",
    ]);
    expect(code).toBe(0);
    const report = AuditExportReport.parse(JSON.parse(stdout));
    const lines = (await Bun.file(out).text()).trimEnd().split("\n");
    expect(lines).toHaveLength(report.entries);
    const trail = await auditTrail(world, id);
    expect(trail.find((each) => each.action === "audit.exported")?.payload).toEqual({
      entries: report.entries,
    });
    const verified = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(AuditVerifyReport.parse(JSON.parse(verified.stdout)).status).toBe("intact");
  });

  test("the text output says how many entries and where they end", async () => {
    const out = join(world.dataRoot, "trail-text.jsonl");
    const { code, stdout } = await world.run(["audit", "export", "--engagement", id, "--out", out]);
    expect(code).toBe(0);
    expect(stdout).toMatch(
      /^Wrote \d+ audit entries of engagement .+, ending at the signed head [0-9a-f]{64}\n$/,
    );
  });
});
