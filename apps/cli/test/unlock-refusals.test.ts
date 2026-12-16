import { describe, expect, test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blockSealWrites, rawSql } from "@aa/audit/testing";
import {
  aaError,
  err,
  type KeyStoreEntryName,
  type KeyStorePort,
  ok,
  UnlockReport,
} from "@aa/core";
import { kekEntryName } from "@aa/crypto";
import {
  engagementFolders,
  jsonErrorCode,
  NAME,
  newWorld,
  privateFile,
} from "./engagement-support.ts";

/** A new engagement in its own world, and `aa unlock --json` on it. */
async function created(options: { keychain?: boolean } = {}) {
  const world = await newWorld(options);
  const report = await world.init();
  const unlock = (overrides = {}) =>
    world.run(["unlock", "--engagement", report.engagementId, "--json"], overrides);
  const seal = join(report.path, "audit", "seal.json");
  const manifest = join(report.path, "engagement.toml");
  return { world, report, unlock, seal, manifest, database: join(report.path, "db.sqlite") };
}

describe("aa unlock stops at anything it cannot trust, and never starts a new audit log", () => {
  test("a deleted seal is tampering (exit 2), and no new seal is written", async () => {
    const { unlock, seal } = await created();
    await rm(seal);
    const result = await unlock();
    expect(result.code).toBe(2);
    expect(jsonErrorCode(result)).toBe("SECURITY_TAMPER_DETECTED");
    expect(await Bun.file(seal).exists()).toBe(false);
  });

  test("a log emptied of every entry and its seal is tampering, not a fresh log", async () => {
    const { unlock, seal, database } = await created();
    await rm(seal);
    rawSql(database, ["DROP TRIGGER audit_log_no_delete"], ["DELETE FROM audit_log"]);
    const result = await unlock();
    expect(jsonErrorCode(result)).toBe("SECURITY_TAMPER_DETECTED");
    expect(await Bun.file(seal).exists()).toBe(false);
  });

  test("a classification edited in engagement.toml is tampering", async () => {
    const { unlock, manifest } = await created();
    const text = await Bun.file(manifest).text();
    await writeFile(manifest, text.replace('classification = "P"', 'classification = "NC"'));
    const result = await unlock();
    expect(result.code).toBe(2);
    expect(jsonErrorCode(result)).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a model endpoint edited in engagement.toml is tampering (B2: it is the egress allow-list)", async () => {
    const { unlock, manifest } = await created();
    const text = await Bun.file(manifest).text();
    const edited = text.replace(
      'endpoint = "http://127.0.0.1:8080/v1"',
      'endpoint = "http://127.0.0.1:9999/v1"',
    );
    expect(edited).not.toBe(text);
    await writeFile(manifest, edited);
    const result = await unlock();
    expect(result.code).toBe(2);
    expect(jsonErrorCode(result)).toBe("SECURITY_TAMPER_DETECTED");
    await writeFile(manifest, text);
    expect((await unlock()).code).toBe(0);
  });

  test("a manifest that is not TOML, or names another engagement, is refused", async () => {
    const { unlock, manifest, report } = await created();
    const text = await Bun.file(manifest).text();
    await writeFile(manifest, "this is = not [ toml");
    expect(jsonErrorCode(await unlock())).toBe("SECURITY_REFUSED");
    const other = Bun.randomUUIDv7();
    await writeFile(manifest, text.replace(`id = "${report.engagementId}"`, `id = "${other}"`));
    expect(jsonErrorCode(await unlock())).toBe("SECURITY_TAMPER_DETECTED");
  });

  test("a wrong passphrase is a security error, with nothing recorded", async () => {
    const { world, unlock } = await created({ keychain: false });
    const wrong = await privateFile(world.dataRoot, "not the synthetic passphrase");
    const result = await unlock({ env: { AA_PASSPHRASE_FILE: wrong } });
    expect(result.code).toBe(2);
    expect(jsonErrorCode(result)).toBe("SECURITY_DECRYPT_FAILED");
    const right = UnlockReport.parse(JSON.parse((await unlock()).stdout));
    expect(right.auditEntries).toBe(4);
  });

  test("with no keychain, no passphrase file and no terminal, it says what to give", async () => {
    const { unlock } = await created({ keychain: false });
    const result = await unlock({ env: {} });
    expect(result.code).toBe(1);
    expect(jsonErrorCode(result)).toBe("USER_INVALID_ARGUMENT");
  });

  test("a KEK gone from the keychain falls back to the passphrase and says why", async () => {
    const { world, unlock, report } = await created();
    await world.keyStore.delete(kekEntryName(report.engagementId));
    const result = UnlockReport.parse(JSON.parse((await unlock()).stdout));
    expect(result.via).toBe("passphrase");
    expect(result.keychainError?.code).toBe("USER_NOT_FOUND");
  });

  test("a seal that cannot be written stops the unlock with an I/O error", async () => {
    const { unlock, seal } = await created();
    const unblock = await blockSealWrites({ sealPath: seal });
    const result = await unlock();
    expect(result.code).toBe(3);
    expect(jsonErrorCode(result)).toBe("INTERNAL_IO");
    await unblock();
    // The unsigned entry the failed seal left is signed again at the next unlock.
    expect((await unlock()).code).toBe(0);
  });

  test("an engagement folder with no manifest (an init that crashed) does not exist", async () => {
    const { world, unlock, manifest } = await created();
    await rm(manifest);
    const result = await unlock();
    expect(result.code).toBe(1);
    expect(jsonErrorCode(result)).toBe("USER_NOT_FOUND");
    expect(await engagementFolders(world.dataRoot)).toHaveLength(1);
  });
});

describe("aa init refuses what it cannot keep", () => {
  test("a hosted model endpoint is refused with exit 2 and nothing is made", async () => {
    const world = await newWorld();
    const args = [
      "init",
      "--name",
      NAME,
      "--class",
      "OS",
      "--endpoint",
      "https://api.openai.com/v1",
    ];
    const result = await world.run([...args, "--json"]);
    expect(result.code).toBe(2);
    expect(jsonErrorCode(result)).toBe("SECURITY_HOSTED_PROVIDER_REFUSED");
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
  });

  test("a short passphrase is refused before anything is made", async () => {
    const world = await newWorld();
    const short = await privateFile(world.dataRoot, "too short");
    const args = ["init", "--name", NAME, "--class", "P", "--json"];
    const result = await world.run(args, { env: { AA_PASSPHRASE_FILE: short } });
    expect(jsonErrorCode(result)).toBe("USER_INVALID_ARGUMENT");
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
  });

  test("a failure before the manifest is written removes the folder and the keychain entries", async () => {
    const world = await newWorld();
    const stored: KeyStoreEntryName[] = [];
    const failing: KeyStorePort = {
      ...world.keyStore,
      set: (name, value) => {
        stored.push(name);
        return name.endsWith("/audit-public-key")
          ? Promise.resolve(err(aaError("INTERNAL_UNEXPECTED", "synthetic keychain failure")))
          : world.keyStore.set(name, value);
      },
    };
    const result = await world.run(["init", "--name", NAME, "--class", "P", "--json"], {
      keyStore: failing,
    });
    expect(result.code).toBe(3);
    expect(await engagementFolders(world.dataRoot)).toEqual([]);
    expect(stored.map((name) => name.split("/").at(-1))).toEqual(["kek", "audit-public-key"]);
    for (const name of stored) expect(await world.keyStore.get(name)).toEqual(ok(null));
  });
});
