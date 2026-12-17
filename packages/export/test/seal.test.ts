import { describe, expect, test } from "bun:test";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { readAuditTrail } from "@aa/audit";
import { auditedEngagement, errorCode, unwrap, verified } from "@aa/audit/testing";
import { AuditEntry, SealManifest } from "@aa/core";
import { sha256Of } from "@aa/crypto";
import { EVIDENCE_FILES_TABLE } from "@aa/store";
import { sealEngagement, verifySealedPack } from "#src/index.ts";
import { EVIDENCE, EXPORTS, SEALED_AT, sealable } from "./support.ts";

const readManifest = async (out: string) =>
  SealManifest.parse(JSON.parse(await Bun.file(join(out, "manifest.json")).text()));

describe("sealing an engagement", () => {
  test("writes its exports, its trail and a manifest of every file and evidence hash", async () => {
    const engagement = await sealable();
    const report = unwrap(await sealEngagement(engagement.input));
    const manifest = await readManifest(engagement.out);
    expect(manifest.files.map((file) => file.path)).toEqual([
      "audit/entries.jsonl",
      "exports/controls-matrix.csv",
      "exports/controls-matrix.xlsx",
    ]);
    const hashes = EVIDENCE.map((text) => sha256Of(new TextEncoder().encode(text)).toHex());
    expect(manifest.evidence.map((file) => file.sha256).toSorted()).toEqual(hashes.toSorted());
    expect(await Bun.file(join(engagement.out, "exports/controls-matrix.csv")).text()).toBe(
      EXPORTS["controls-matrix.csv"] ?? "",
    );
    expect(manifest).toMatchObject({
      engagementId: engagement.engagementId,
      sealedAt: SEALED_AT,
      audit: { entries: 3 },
      publicKey: engagement.publicKey.toBase64(),
    });
    expect(report).toMatchObject({
      engagementId: engagement.engagementId,
      evidence: 2,
      exports: 2,
      auditEntries: 3,
      auditHead: manifest.audit.head,
      publicKeyFingerprint: sha256Of(engagement.publicKey).toHex(),
    });
    unwrap(await engagement.store.close());
  });

  test("the trail in the pack is every entry up to the signed head it names", async () => {
    const engagement = await sealable();
    unwrap(await sealEngagement(engagement.input));
    const manifest = await readManifest(engagement.out);
    const text = await Bun.file(join(engagement.out, "audit/entries.jsonl")).text();
    const entries = text
      .trimEnd()
      .split("\n")
      .map((line) => AuditEntry.parse(JSON.parse(line)));
    expect(entries.map((entry) => entry.seq)).toEqual([0, 1, 2]);
    expect(entries[0]?.action).toBe("engagement.created");
    expect(manifest.audit.entries).toBe(entries.length);
    unwrap(await engagement.store.close());
  });

  test("records engagement.sealed with the manifest's SHA-256, after the head it signed", async () => {
    const engagement = await sealable();
    const report = unwrap(await sealEngagement(engagement.input));
    const written = await Bun.file(join(engagement.out, "manifest.json")).bytes();
    expect(report.manifestSha256).toBe(sha256Of(written).toHex());
    const trail = unwrap(await readAuditTrail(engagement.store, engagement.publicKey));
    expect(trail.entries.at(-1)).toMatchObject({
      seq: 3,
      actor: "assessor",
      action: "engagement.sealed",
      payload: { evidence: 2, files: 3, auditEntries: 3, manifestSha256: report.manifestSha256 },
    });
    expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 4 });
    unwrap(await engagement.store.close());
  });

  test("verifies offline, with only the public key, after the engagement is gone", async () => {
    const engagement = await sealable();
    unwrap(await sealEngagement(engagement.input));
    unwrap(await engagement.store.close());
    engagement.session.lock();
    await rm(engagement.store.paths.root, { recursive: true, force: true });
    const pinned = unwrap(await verifySealedPack(engagement.out, engagement));
    expect(pinned).toMatchObject({
      status: "intact",
      engagementId: engagement.engagementId,
      files: 3,
      evidence: 2,
      auditEntries: 3,
      pinned: true,
      problem: null,
    });
    const unpinned = unwrap(await verifySealedPack(engagement.out));
    expect(unpinned).toMatchObject({ status: "consistent", pinned: false, problem: null });
  });

  test("an engagement with no evidence and no exports seals its trail alone", async () => {
    const engagement = await sealable([], {});
    const report = unwrap(await sealEngagement(engagement.input));
    expect(report).toMatchObject({ evidence: 0, exports: 0 });
    expect((await readdir(engagement.out)).toSorted()).toEqual(["audit", "manifest.json"]);
    expect(unwrap(await verifySealedPack(engagement.out, engagement)).status).toBe("intact");
    unwrap(await engagement.store.close());
  });

  test("refuses a path that is already there, and records nothing", async () => {
    const engagement = await sealable();
    unwrap(await sealEngagement(engagement.input));
    const again = await sealEngagement(engagement.input);
    expect(errorCode(again)).toBe("USER_CONFLICT");
    expect(await verified(engagement)).toMatchObject({ status: "intact", entries: 4 });
    expect(unwrap(await verifySealedPack(engagement.out, engagement)).status).toBe("intact");
    unwrap(await engagement.store.close());
  });

  test("refuses an evidence copy that is not its recorded file, before writing anything", async () => {
    const engagement = await sealable();
    const [file] = unwrap(await engagement.store.list(EVIDENCE_FILES_TABLE));
    if (file === undefined) throw new Error("no evidence");
    const other = new TextEncoder().encode("Synthetic replacement content.");
    unwrap(
      await engagement.store.writeEvidence(
        file.blobId,
        (async function* () {
          yield other;
        })(),
      ),
    );
    expect(errorCode(await sealEngagement(engagement.input))).toBe("SECURITY_TAMPER_DETECTED");
    expect(await Bun.file(join(engagement.out, "manifest.json")).exists()).toBe(false);
    expect(await verified(engagement)).toMatchObject({ entries: 3 });
    unwrap(await engagement.store.close());
  });

  test("refuses a file in exports/ the store did not write, before writing anything", async () => {
    const engagement = await sealable();
    await Bun.write(join(engagement.store.paths.exports, "planted.xlsx"), "synthetic");
    expect(errorCode(await sealEngagement(engagement.input))).toBe("SECURITY_TAMPER_DETECTED");
    expect(await Bun.file(join(engagement.out, "manifest.json")).exists()).toBe(false);
    unwrap(await engagement.store.close());
  });

  test("refuses a log that fails verification and removes the folder it began", async () => {
    const engagement = await sealable();
    await Bun.write(engagement.sealPath, "{}");
    expect(errorCode(await sealEngagement(engagement.input))).toBe("SECURITY_TAMPER_DETECTED");
    expect(await readdir(join(engagement.out, "..")).catch(() => [])).not.toContain("pack");
    unwrap(await engagement.store.close());
  });

  test("a pack signed by one engagement does not verify against another's key", async () => {
    const engagement = await sealable();
    unwrap(await sealEngagement(engagement.input));
    const other = await auditedEngagement();
    const report = unwrap(await verifySealedPack(engagement.out, other));
    expect(report).toMatchObject({ status: "tampered", problem: { kind: "public_key_mismatch" } });
    unwrap(await engagement.store.close());
    unwrap(await other.store.close());
  });
});
