import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkDestructionRecord } from "@aa/audit";
import {
  AuditVerifyReport,
  DestroyReport,
  type EngagementManifest,
  LockReport,
  UnlockReport,
} from "@aa/core";
import { auditKeyPinEntryName, kekEntryName } from "@aa/crypto";
import { readDestructionRecord } from "@aa/store";
import { parseManifest } from "#src/engagement/manifest.ts";
import { filesWithCanary } from "./canary-scan.ts";
import {
  engagementFolders,
  jsonErrorCode,
  NAME,
  newWorld,
  scriptedPrompter,
} from "./engagement-support.ts";

const manifestOf = async (path: string): Promise<EngagementManifest> => {
  const parsed = parseManifest(await Bun.file(join(path, "engagement.toml")).text());
  if (!parsed.ok) throw new Error(parsed.error.code);
  return parsed.value;
};

describe("aa init, lock, unlock and destroy (end to end, in process)", () => {
  test("creates, locks, unlocks and destroys an engagement with a keychain", async () => {
    const world = await newWorld();
    const since = Date.now();
    const created = await world.init();
    const id = created.engagementId;
    expect(created).toMatchObject({ keychain: true, auditKeyPinned: true });
    expect(created.recoveryCode).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){16}$/);
    const manifest = await manifestOf(created.path);
    expect(manifest).toMatchObject({ id, classification: "P", ismVersion: "2000.06" });
    expect(manifest.keys.keychain).toBeDefined();
    expect(manifest.auditKey.publicKey).toBe(created.auditPublicKey);
    expect(await filesWithCanary([world.dataRoot], since, NAME)).toEqual([]);

    const locked = await world.run(["lock", "--engagement", id, "--json"]);
    expect(locked.code).toBe(0);
    expect(LockReport.parse(JSON.parse(locked.stdout))).toEqual({ engagementId: id, locked: true });

    const unlocked = await world.run(["unlock", "--engagement", id, "--json"]);
    expect(unlocked.code).toBe(0);
    // Init's two entries (created, locked), then this session's unlock and lock.
    expect(UnlockReport.parse(JSON.parse(unlocked.stdout))).toEqual({
      engagementId: id,
      via: "keychain",
      keychainError: null,
      auditEntries: 4,
    });

    const recovered = await world.run(["unlock", "--engagement", id, "--recovery", "--json"], {
      prompter: scriptedPrompter([created.recoveryCode ?? ""]),
    });
    expect(UnlockReport.parse(JSON.parse(recovered.stdout))).toMatchObject({ via: "recovery" });

    const verified = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(verified.code).toBe(0);
    const report = AuditVerifyReport.parse(JSON.parse(verified.stdout));
    expect(report).toMatchObject({ status: "intact", pinned: true, entries: 6 });

    const destroyed = await world.run(["destroy", "--engagement", id, "--yes", "--json"]);
    expect(destroyed.code).toBe(0);
    const { record, recordPath } = DestroyReport.parse(JSON.parse(destroyed.stdout));
    expect(record).toMatchObject({
      engagementId: id,
      auditStatus: "intact",
      auditEntries: 6,
      auditHead: report.head,
      publicKey: created.auditPublicKey,
    });
    expect(recordPath).toBe(join(world.dataRoot, "destroyed", `${id}.json`));
    const kept = await readDestructionRecord(world.dataRoot, id);
    const publicKey = Uint8Array.fromBase64(created.auditPublicKey);
    expect(kept.ok && (await checkDestructionRecord(kept.value ?? "", publicKey)).ok).toBe(true);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    expect(await world.keyStore.get(kekEntryName(id))).toEqual({ ok: true, value: null });
    expect(await world.keyStore.get(auditKeyPinEntryName(id))).toEqual({ ok: true, value: null });

    const after = await world.run(["unlock", "--engagement", id, "--json"]);
    expect(after.code).toBe(1);
    expect(jsonErrorCode(after)).toBe("USER_NOT_FOUND");
  });

  test("with no keychain (headless), every unlock takes the passphrase, and nothing is pinned", async () => {
    const world = await newWorld({ keychain: false });
    const created = await world.init("--no-recovery");
    expect(created).toMatchObject({ keychain: false, auditKeyPinned: false, recoveryCode: null });
    expect((await manifestOf(created.path)).keys).not.toContainKeys(["keychain", "recovery"]);
    const id = created.engagementId;

    const unlocked = await world.run(["unlock", "--engagement", id, "--json"]);
    expect(unlocked.code).toBe(0);
    expect(unlocked.stderr).toContain("AA_PASSPHRASE_FILE");
    // An engagement made with no keychain has no keychain wrap to explain.
    expect(UnlockReport.parse(JSON.parse(unlocked.stdout))).toMatchObject({
      via: "passphrase",
      keychainError: null,
    });
    const recovery = await world.run(["unlock", "--engagement", id, "--recovery", "--json"], {
      prompter: scriptedPrompter(["0000"]),
    });
    expect(jsonErrorCode(recovery)).toBe("USER_NOT_FOUND");

    const unpinned = await world.run(["audit", "verify", "--engagement", id, "--json"]);
    expect(unpinned.code).toBe(1);
    expect(AuditVerifyReport.parse(JSON.parse(unpinned.stdout)).status).toBe("consistent");
    const args = ["--engagement", id, "--public-key", created.auditPublicKey, "--json"];
    const pinned = await world.run(["audit", "verify", ...args]);
    expect(pinned.code).toBe(0);

    const destroyed = await world.run(["destroy", "--engagement", id, "--yes"]);
    expect(destroyed.code).toBe(0);
    expect(destroyed.stdout).toContain(`Engagement ${id} destroyed`);
    expect(destroyed.stdout).toContain("audit log   intact, 4 entries");
  });

  test("the text output shows the recovery code once and how to keep the audit key", async () => {
    const world = await newWorld({ keychain: false });
    const result = await world.run(["init", "--name", NAME, "--class", "OS"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("no OS keychain here: the passphrase is needed at each unlock");
    expect(result.stdout).toContain("aa audit verify --public-key <key>");
    expect(result.stdout).toMatch(/It is shown only now.*\n {2}[0-9A-F]{4}(-[0-9A-F]{4}){16}\n$/);
    const [id = ""] = await engagementFolders(world.dataRoot);
    const unlocked = await world.run(["unlock", "--engagement", id]);
    expect(unlocked.stdout).toContain(
      "unlocked with the passphrase; its audit log and seal check out (4 entries)",
    );
    expect(unlocked.stdout).toContain("Locked again");
    const locked = await world.run(["lock", "--engagement", id]);
    expect(locked.stdout).toBe(
      `Engagement ${id} is locked: no aa process holds its keys once its command ends.\n`,
    );
  });

  test("lock and unlock of an unknown or malformed id are user errors", async () => {
    const world = await newWorld();
    const unknown = Bun.randomUUIDv7();
    for (const command of ["lock", "unlock", "destroy"]) {
      const missing = await world.run(
        [command, "--engagement", unknown, "--yes", "--json"].filter(
          (arg) => command === "destroy" || arg !== "--yes",
        ),
      );
      expect(missing.code).toBe(1);
      expect(jsonErrorCode(missing)).toBe("USER_NOT_FOUND");
    }
    const malformed = await world.run(["lock", "--engagement", "../elsewhere", "--json"]);
    expect(jsonErrorCode(malformed)).toBe("USER_INVALID_ARGUMENT");
  });

  test("verify checks against the pin, and refuses a pin that is not a key", async () => {
    const world = await newWorld();
    const { engagementId: id } = await world.init();
    const verify = () => world.run(["audit", "verify", "--engagement", id, "--json"]);
    const pin = auditKeyPinEntryName(id);
    await world.keyStore.set(pin, new Uint8Array(32).fill(7).toBase64());
    const other = await verify();
    expect(other.code).toBe(2);
    expect(AuditVerifyReport.parse(JSON.parse(other.stdout)).status).toBe("tampered");
    await world.keyStore.set(pin, "not a key");
    const malformed = await verify();
    expect(malformed.code).toBe(2);
    expect(jsonErrorCode(malformed)).toBe("SECURITY_REFUSED");
  });
});
