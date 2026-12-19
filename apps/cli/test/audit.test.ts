import { describe, expect, test } from "bun:test";
import { auditedEngagement, rawSql, unwrap } from "@aa/audit/testing";
import {
  AaErrorJson,
  type AuditVerifyReport,
  EngagementId,
  AuditVerifyReport as Report,
} from "@aa/core";
import { tempDataRoot } from "@aa/store/testing";
import { renderAuditVerifyText } from "#src/audit/render.ts";
import { runAa } from "./run-aa.ts";

/** Two synthetic engagements in one data root: one left alone, one edited on disk. */
const dataRoot = await tempDataRoot();
const intact = await auditedEngagement(3, dataRoot);
const edited = await auditedEngagement(3, dataRoot);
unwrap(await intact.store.close());
unwrap(await edited.store.close());
rawSql(
  edited.databasePath,
  ["DROP TRIGGER audit_log_no_delete"],
  ["DELETE FROM audit_log WHERE seq = 1"],
);
const publicKey = intact.publicKey.toBase64();

const verify = (...args: string[]) => runAa(["audit", "verify", "--data-dir", dataRoot, ...args]);
const parseReport = (stdout: string): AuditVerifyReport => Report.parse(JSON.parse(stdout));

describe("aa audit verify (end to end)", () => {
  test("an untouched log with no key given is only consistent, says so and exits 1", async () => {
    const { code, stdout, stderr } = await verify("--engagement", intact.engagementId);
    expect(code).toBe(1);
    expect(stderr).toBe("");
    expect(stdout).toContain(
      `Audit log of engagement ${intact.engagementId}: consistent, but NOT verified: no public key was given`,
    );
    expect(stdout).toContain("Pass --public-key from a trusted copy");
    expect(stdout).toContain("3, 3 signed");
    expect(stdout).toContain("compare with your recorded copy");
  });

  test("an untouched log checked against its key is intact and exits 0", async () => {
    const args = ["--engagement", intact.engagementId, "--public-key", publicKey];
    const { code, stdout } = await verify(...args);
    expect(code).toBe(0);
    expect(stdout).toContain(`Audit log of engagement ${intact.engagementId}: intact\n`);
    expect(stdout).not.toContain("NOT verified");
  });

  test("with --public-key and --json, the report is one document and says it was pinned", async () => {
    const args = ["--engagement", intact.engagementId, "--public-key", publicKey, "--json"];
    const { code, stdout } = await verify(...args);
    expect(code).toBe(0);
    const report = parseReport(stdout);
    expect(report).toMatchObject({ status: "intact", entries: 3, signedEntries: 3, pinned: true });
    expect(report.problem).toBeNull();
  });

  test("a deleted entry is reported as tampered and exits 2 (security)", async () => {
    const { code, stdout, stderr } = await verify("--engagement", edited.engagementId);
    expect(code).toBe(2);
    expect(stderr).toBe("");
    expect(stdout).toContain(": TAMPERED");
    expect(stdout).toContain("an entry is missing, repeated or out of order (entry 1)");
  });

  test("with --json, a tampered log is still one report, with the first problem", async () => {
    const { code, stdout } = await verify("--engagement", edited.engagementId, "--json");
    expect(code).toBe(2);
    expect(parseReport(stdout)).toMatchObject({
      status: "tampered",
      problem: { kind: "sequence_gap", seq: 1 },
    });
  });

  test("another engagement's key, given as the pin, is a mismatch", async () => {
    const args = ["--engagement", edited.engagementId, "--public-key", publicKey, "--json"];
    const { code, stdout } = await verify(...args);
    expect(code).toBe(2);
    expect(parseReport(stdout).problem).toEqual({ kind: "public_key_mismatch", seq: null });
  });

  test("AA_DATA_DIR is the data root when --data-dir is not given", async () => {
    const args = ["audit", "verify", "--engagement", intact.engagementId, "--json"];
    const { code, stdout } = await runAa(args, { AA_DATA_DIR: dataRoot });
    expect(code).toBe(1);
    expect(parseReport(stdout)).toMatchObject({ status: "consistent", pinned: false });
  });

  test("an unknown engagement is a user error, as JSON with --json", async () => {
    const args = ["--engagement", EngagementId.generate(), "--json"];
    const { code, stdout } = await verify(...args);
    expect(code).toBe(1);
    expect(AaErrorJson.parse(JSON.parse(stdout)).code).toBe("USER_NOT_FOUND");
  });

  test("a malformed engagement id is a user error", async () => {
    const { code, stderr } = await verify("--engagement", "../elsewhere");
    expect(code).toBe(1);
    expect(stderr).toContain("USER_INVALID_ARGUMENT");
  });

  test("a public key that is not 32 bytes of base64 is a usage error", async () => {
    const args = ["--engagement", intact.engagementId, "--public-key", "AAAA"];
    const { code, stderr } = await verify(...args);
    expect(code).toBe(1);
    expect(stderr).toContain("expected a 32-byte Ed25519 public key in base64");
    const json = await verify(...args, "--json");
    expect(json.code).toBe(1);
    expect(AaErrorJson.parse(JSON.parse(json.stdout)).code).toBe("USER_INVALID_ARGUMENT");
  });

  test("--engagement is required", async () => {
    const { code, stderr } = await runAa(["audit", "verify", "--data-dir", dataRoot]);
    expect(code).toBe(1);
    expect(stderr).toContain("--engagement <id>");
  });
});

describe("aa audit verify --expect-head (issue #100)", () => {
  const pinnedJson = (...extra: string[]) =>
    verify("--engagement", intact.engagementId, "--public-key", publicKey, "--json", ...extra);

  test("the head it prints passes; a head the log does not reach is tampered", async () => {
    const report = parseReport((await pinnedJson()).stdout);
    const head = `${report.signedEntries}:${report.head}`;
    const text = await verify("--engagement", intact.engagementId, "--public-key", publicKey);
    expect(text.stdout).toContain(`  record      ${head} (keep outside the data folder`);
    const same = await pinnedJson("--expect-head", head);
    expect(same.code).toBe(0);
    const ahead = await pinnedJson("--expect-head", `4:${report.head}`);
    expect(ahead.code).toBe(2);
    expect(parseReport(ahead.stdout).problem).toEqual({ kind: "rolled_back", seq: 3 });
  });

  test("a malformed head is a usage error", async () => {
    const bad = await pinnedJson("--expect-head", "three:abc");
    expect(bad.code).toBe(1);
    expect(AaErrorJson.parse(JSON.parse(bad.stdout)).code).toBe("USER_INVALID_ARGUMENT");
  });
});

describe("renderAuditVerifyText", () => {
  const base: AuditVerifyReport = {
    engagementId: intact.engagementId,
    status: "tampered",
    entries: 2,
    signedEntries: null,
    head: null,
    signedAt: null,
    publicKeyFingerprint: null,
    pinned: false,
    problem: { kind: "seal_missing", seq: null },
  };

  test("a log with no valid seal shows the problem and the count, and nothing it could not check", () => {
    expect(renderAuditVerifyText(base)).toBe(
      [
        `Audit log of engagement ${intact.engagementId}: TAMPERED`,
        "  problem     the signed seal (audit/seal.json) is missing",
        "  entries     2",
        "",
      ].join("\n"),
    );
  });

  test("a pinned check says the key given was used", () => {
    const text = renderAuditVerifyText({
      ...base,
      status: "intact",
      problem: null,
      signedEntries: 2,
      head: "a".repeat(64),
      signedAt: "2026-12-01T00:00:00.000Z",
      publicKeyFingerprint: "b".repeat(64),
      pinned: true,
    });
    expect(text).toContain(": intact\n");
    expect(text).toContain(
      `  key         ${"b".repeat(64)} (the key given, or pinned in the keychain at aa init)\n`,
    );
    expect(text).not.toContain("problem");
  });

  test("an unpinned check says plainly what it does not prove", () => {
    const text = renderAuditVerifyText({
      ...base,
      status: "consistent",
      problem: null,
      signedEntries: 2,
      head: "a".repeat(64),
      signedAt: "2026-12-01T00:00:00.000Z",
      publicKeyFingerprint: "b".repeat(64),
    });
    expect(text).toContain(": consistent, but NOT verified: no public key was given\n");
    expect(text).toContain("could\n  write a new log and sign it with their own key");
    expect(text).toContain("(the seal's own key: compare with your recorded copy");
  });
});
